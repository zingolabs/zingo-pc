import Modal from "react-modal";
import { useContext, useEffect, useState } from "react";
import cstyles from "../../common/Common.module.css";
import { ContextApp } from "../../../context/ContextAppState";
import { FIAT_NAMES, FiatCode, fiatsFor, isFiatCode, regionFiats } from "../../../price/fiatCurrencies";

type CurrencyModalProps = {
  modalIsOpen: boolean;
  closeModal: () => void;
};

const option = (code: FiatCode) => (
  <option key={code} value={code}>
    {code} — {FIAT_NAMES[code]}
  </option>
);

/** Picks the currency fiat values are shown in, with the currencies of the system's regions first. */
const CurrencyModal = ({ modalIsOpen, closeModal }: CurrencyModalProps) => {
  const { fiat, setFiatCurrency } = useContext(ContextApp);
  const [draft, setDraft] = useState<FiatCode>(fiat.currency);
  const { recommended, rest } = fiatsFor(regionFiats(navigator.languages));

  useEffect(() => {
    if (modalIsOpen) setDraft(fiat.currency);
  }, [modalIsOpen, fiat.currency]);

  const save = () => {
    setFiatCurrency(draft);
    closeModal();
  };

  return (
    <Modal
      isOpen={modalIsOpen}
      onRequestClose={closeModal}
      className={cstyles.centredsheet}
      overlayClassName={cstyles.modalOverlay}
      style={{ content: { maxWidth: 520 } }}
    >
      <div className={`${cstyles.xlarge} ${cstyles.center}`}>Currency</div>

      <div className={cstyles.well} style={{ marginTop: 24 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div className={cstyles.small}>Show values in</div>
          <select
            aria-label="Currency"
            className={cstyles.fieldselect}
            style={{ marginLeft: 16, minWidth: 260 }}
            value={draft}
            onChange={(e) => isFiatCode(e.target.value) && setDraft(e.target.value)}
          >
            {recommended.length > 0 && <optgroup label="Recommended">{recommended.map(option)}</optgroup>}
            <optgroup label={recommended.length > 0 ? "All currencies" : "Currencies"}>{rest.map(option)}</optgroup>
          </select>
        </div>
        <div className={cstyles.small} style={{ opacity: 0.6, marginTop: 12 }}>
          A price other than USD comes from CoinGecko and Coinbase over the Nym mixnet, once a minute. Past transactions
          keep their USD value, shown only in USD.
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 24 }}>
        <button type="button" className={cstyles.secondarybutton} onClick={closeModal}>
          Cancel
        </button>
        <button type="button" className={cstyles.primarybutton} onClick={save}>
          Save
        </button>
      </div>
    </Modal>
  );
};

export default CurrencyModal;
