import React, { useCallback, useEffect, useRef, useState } from "react";
import { CameraIcon, ImageIcon, QrCodeIcon } from "lucide-react";
import Icon from "../ui/Icon";
import { Modal } from "../ui/Modal";
import Button from "../ui/Button";
import Select from "../ui/Select";
import AlertBanner from "../ui/AlertBanner";
import { useI18n } from "../../i18n/i18n";
import styles from "./ScanQrModal.module.css";
import { decodeQrFromVideo, readQrFromImageFile } from "../../utils/qrImage";
import { cameraErrorMessage, cameraPlatform } from "../../utils/camera";
import { ipcRenderer } from "../../electronBridge";

type ScanQrModalProps = {
  modalIsOpen: boolean;
  closeModal: () => void;
  /** The text the code carried. The caller decides what it is worth. */
  onScanned: (text: string) => void;
  /**
   * Judges the scanned text before it is handed over: the message to show, or
   * null to accept it. Without one, anything a code carries is accepted.
   */
  validate?: (text: string) => Promise<string | null>;
};

/** How often a camera frame is read while the preview runs. */
const CAMERA_SCAN_INTERVAL_MS = 250;

/**
 * Reads a QR code out of an image or from the camera.
 *
 * Images come three ways, because they suit different moments on a desktop: a
 * payment request saved as a file, the same file dragged from a folder, and a
 * screenshot of a code on screen, which never becomes a file at all. The
 * camera is for a code on paper or on a phone.
 *
 * Everything is read in memory and thrown away: no image or frame is stored
 * or sent. The camera is released as soon as a code is read, the camera view
 * is left, or the dialog closes.
 */
const ScanQrModal: React.FC<ScanQrModalProps> = ({ modalIsOpen, closeModal, onScanned, validate }) => {
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState<boolean>(false);
  const [draggingOver, setDraggingOver] = useState<boolean>(false);
  const [cameraOn, setCameraOn] = useState<boolean>(false);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [cameraId, setCameraId] = useState<string>("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const frameCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Hands the text over when the caller accepts it; otherwise says why and
  // reports false, so the camera keeps looking for a better code.
  const accept = useCallback(
    async (text: string): Promise<boolean> => {
      const rejected = validate ? await validate(text) : null;
      if (rejected) {
        setError(rejected);
        return false;
      }
      onScanned(text);
      closeModal();
      return true;
    },
    [closeModal, onScanned, validate],
  );

  // The camera reads the latest accept through this ref. As an effect
  // dependency it restarted the camera whenever the caller re-rendered — Send
  // does every few seconds — which showed as the preview blinking to black.
  const acceptRef = useRef(accept);
  acceptRef.current = accept;

  const handleImage = useCallback(
    async (file: Blob | null | undefined) => {
      if (!file) return;
      setError(null);
      setReading(true);
      try {
        const result = await readQrFromImageFile(file);
        if (!result.ok) {
          setError(
            result.reason === "no-code"
              ? "No QR code found in that image."
              : "That file could not be read as an image.",
          );
          return;
        }
        await accept(result.text);
      } finally {
        setReading(false);
      }
    },
    [accept],
  );

  // A screenshot of a code on screen is the fastest route of the three, and it
  // never becomes a file: the paste lands on the window, not on a field.
  useEffect(() => {
    if (!modalIsOpen) return;
    const onPaste = (event: ClipboardEvent) => {
      const image = Array.from(event.clipboardData?.items ?? []).find((item) => item.type.startsWith("image/"));
      if (!image) return;
      event.preventDefault();
      void handleImage(image.getAsFile());
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [modalIsOpen, handleImage]);

  // The camera, while its view is on: opened, read a few times a second, and
  // released on every way out. Reopened when another camera is chosen.
  useEffect(() => {
    if (!modalIsOpen || !cameraOn) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    let lastRejected = "";

    const stop = () => {
      clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
      if (videoRef.current) videoRef.current.srcObject = null;
    };

    (async () => {
      // macOS asks the user once; a refusal there never reaches getUserMedia.
      const allowed: boolean = await ipcRenderer.invoke("camera:request-access").catch(() => false);
      if (cancelled) return;
      if (!allowed) {
        setError(cameraErrorMessage("NotAllowedError", cameraPlatform()));
        setCameraOn(false);
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: cameraId ? { deviceId: { exact: cameraId } } : true,
          audio: false,
        });
      } catch (e) {
        if (!cancelled) {
          setError(cameraErrorMessage((e as { name?: string })?.name, cameraPlatform()));
          setCameraOn(false);
        }
        return;
      }
      if (cancelled || !videoRef.current) {
        stop();
        return;
      }
      videoRef.current.srcObject = stream;
      await videoRef.current.play().catch(() => undefined);

      // Labels are only filled in once a camera has been allowed, so the list
      // is read now rather than before.
      const devices = await navigator.mediaDevices.enumerateDevices().catch(() => [] as MediaDeviceInfo[]);
      if (!cancelled) setCameras(devices.filter((d) => d.kind === "videoinput"));

      const canvas = frameCanvasRef.current ?? document.createElement("canvas");
      frameCanvasRef.current = canvas;
      let busy = false;
      timer = setInterval(async () => {
        if (busy || !videoRef.current) return;
        const text = decodeQrFromVideo(videoRef.current, canvas);
        // The same refused code stays in view for many frames; judge it once.
        if (!text || text === lastRejected) return;
        busy = true;
        const taken = await acceptRef.current(text);
        busy = false;
        if (taken) stop();
        else lastRejected = text;
      }, CAMERA_SCAN_INTERVAL_MS);
    })();

    return () => {
      cancelled = true;
      stop();
    };
  }, [modalIsOpen, cameraOn, cameraId]);

  return (
    <Modal
      isOpen={modalIsOpen}
      onClose={closeModal}
      title={t("scanqr.title")}
      footer={
        <>
          <Button variant="quiet" onClick={closeModal}>
            {t("cancel")}
          </Button>
          {cameraOn ? (
            <Button
              variant="secondary"
              icon={ImageIcon}
              onClick={() => {
                setError(null);
                setCameraOn(false);
              }}
            >
              {t("scanqr.use-image")}
            </Button>
          ) : (
            <>
              <Button
                variant="secondary"
                icon={CameraIcon}
                disabled={reading}
                onClick={() => {
                  setError(null);
                  setCameraOn(true);
                }}
              >
                {t("scanqr.camera")}
              </Button>
              <Button
                variant="primary"
                icon={ImageIcon}
                disabled={reading}
                onClick={() => fileInputRef.current?.click()}
              >
                {t("scanqr.choose-image")}
              </Button>
            </>
          )}
        </>
      }
    >
      {cameraOn ? (
        <div className={styles.camera}>
          <video ref={videoRef} aria-label={t("scanqr.preview")} muted playsInline className={styles.video} />
          <div className={styles.hint}>{t("scanqr.hold")}</div>
          {cameras.length > 1 && (
            <Select
              aria-label={t("scanqr.camera")}
              value={cameraId}
              onChange={(e) => setCameraId(e.target.value)}
              options={[
                { value: "", label: t("scanqr.default-camera") },
                ...cameras.map((camera, i) => ({
                  value: camera.deviceId,
                  label: camera.label || t("scanqr.camera-n", { n: i + 1 }),
                })),
              ]}
            />
          )}
        </div>
      ) : (
        <div
          role="region"
          aria-label={t("scanqr.drop-label")}
          onDragOver={(e) => {
            e.preventDefault();
            setDraggingOver(true);
          }}
          onDragLeave={() => setDraggingOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDraggingOver(false);
            void handleImage(e.dataTransfer?.files?.[0]);
          }}
          className={`${styles.drop} ${draggingOver ? styles.dropOver : ""}`}
        >
          <Icon icon={QrCodeIcon} size="token-lg" />
          <div>{reading ? t("scanqr.reading") : t("scanqr.drop-text")}</div>
        </div>
      )}

      {!!error && (
        <AlertBanner tone="danger" className={styles.error}>
          {error}
        </AlertBanner>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        aria-label={t("scanqr.image-label")}
        hidden
        onChange={(e) => {
          void handleImage(e.target.files?.[0]);
          // Same file twice in a row must fire the change again.
          e.target.value = "";
        }}
      />
    </Modal>
  );
};

export default ScanQrModal;
