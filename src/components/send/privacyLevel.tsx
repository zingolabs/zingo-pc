import React, { useCallback, useContext, useEffect, useState } from "react";
import { AddressKindEnum, ServerChainNameEnum, ToAddrClass, TotalBalanceClass } from "../appstate";
import { native } from "../../electronBridge";
import { ContextApp } from "../../context/ContextAppState";
import { Badge, type Tone } from "../ui/Badge";
import { useI18n } from "../../i18n/i18n";

const PRIVACY_RANK: { [level: string]: number } = { Private: 0, "Amount Revealed": 1, Deshielded: 2 };

/**
 * The privacy of the transaction as a whole: the weakest of its outputs. One
 * deshielded recipient makes the transaction deshielded, whatever the others
 * receive, and a verdict that could not be reached ("-") outranks them all.
 */
export const worstPrivacyLevel = (levels: string[]): string => {
  if (levels.length === 0) {
    return "-";
  }
  return levels.reduce((worst: string, level: string) =>
    (PRIVACY_RANK[level] ?? 3) > (PRIVACY_RANK[worst] ?? 3) ? level : worst,
  );
};

/** A privacy level as the badge that says it, or none for a verdict not reached. */
const PRIVACY_LOOK: { [level: string]: { key: string; tone: Tone } } = {
  Private: { key: "send.private", tone: "accent" },
  "Amount Revealed": { key: "send.amountrevealed", tone: "warning" },
  Deshielded: { key: "send.deshielded", tone: "transparent" },
};

/** Each recipient's privacy level for a send of totalOut (amounts plus fee), in order; empty until known. */
export const usePrivacyLevels = (
  recipients: ToAddrClass[],
  totalOut: number,
  totalBalance: TotalBalanceClass,
): string[] => {
  const { currentWallet } = useContext(ContextApp);
  const [privacyLevels, setPrivacyLevels] = useState<string[]>([]);
  const currentChainName = currentWallet?.chain_name ?? ServerChainNameEnum.mainChainName;

  // `totalOut` is what the whole transaction spends, every recipient plus the
  // fee. The pool it is drawn from is decided by that total, not by this one
  // recipient's amount: two small payments that each fit in Orchard can still
  // need Sapling together, and that changes what each of them reveals.
  const getPrivacyLevel = useCallback(
    async (toaddr: ToAddrClass, totalOut: number) => {
      if (!toaddr.to) {
        return "-";
      }

      let from: "orchard" | "orchard+sapling" | "sapling" | "" = "";
      // Orchard and Ironwood are one shielded pool (Ironwood is Orchard at
      // NU6.3); after migration the funds sit in Ironwood, so both count as the
      // orchard-equivalent private source and the privacy verdicts below stay
      // the same.
      const confirmedShielded = totalBalance.confirmedOrchardBalance + totalBalance.confirmedIronwoodBalance;
      if (totalOut <= confirmedShielded) {
        from = "orchard";
      } else if (confirmedShielded > 0 && totalOut <= confirmedShielded + totalBalance.confirmedSaplingBalance) {
        from = "orchard+sapling";
      } else if (totalOut <= totalBalance.confirmedSaplingBalance) {
        from = "sapling";
      }

      if (from === "") {
        return "-";
      }

      let resultJSON;
      try {
        const result: string = await native.parse_address(toaddr.to);
        if (!result) {
          return "-";
        }

        try {
          resultJSON = JSON.parse(result);
        } catch (error) {
          console.error("parse-address", error);
          return "-";
        }
      } catch (error) {
        console.error(`Critical Error parse address ${error}`);
        return "-";
      }

      const currChain = currentChainName;

      if (
        !(
          resultJSON &&
          resultJSON.status &&
          resultJSON.status === "success" &&
          resultJSON.chain_name &&
          resultJSON.chain_name === currChain
        )
      ) {
        return "-";
      }

      if (resultJSON.status !== "success") {
        return "-";
      }

      // Private -> orchard to orchard (UA with orchard receiver)
      if (
        from === "orchard" &&
        resultJSON.address_kind === AddressKindEnum.unified &&
        resultJSON.receivers_available?.includes("orchard")
      ) {
        return "Private";
      }

      // Private -> sapling to sapling (ZA or UA with sapling receiver and NO orchard receiver)
      if (
        from === "sapling" &&
        (resultJSON.address_kind === AddressKindEnum.sapling ||
          (resultJSON.address_kind === AddressKindEnum.unified &&
            resultJSON.receivers_available?.includes("sapling") &&
            !resultJSON.receivers_available?.includes("orchard")))
      ) {
        return "Private";
      }

      // Amount Revealed -> orchard to sapling (ZA or UA with sapling receiver)
      if (
        from === "orchard" &&
        (resultJSON.address_kind === AddressKindEnum.sapling ||
          (resultJSON.address_kind === AddressKindEnum.unified && resultJSON.receivers_available?.includes("sapling")))
      ) {
        return "Amount Revealed";
      }

      // Amount Revealed -> sapling to orchard (UA with orchard receiver)
      if (
        from === "sapling" &&
        resultJSON.address_kind === AddressKindEnum.unified &&
        resultJSON.receivers_available?.includes("orchard")
      ) {
        return "Amount Revealed";
      }

      // Amount Revealed -> sapling+orchard to orchard or sapling (UA with orchard receiver or ZA or
      // UA with sapling receiver)
      if (
        from === "orchard+sapling" &&
        (resultJSON.address_kind === AddressKindEnum.sapling ||
          (resultJSON.address_kind === AddressKindEnum.unified &&
            (resultJSON.receivers_available?.includes("orchard") ||
              resultJSON.receivers_available?.includes("sapling"))))
      ) {
        return "Amount Revealed";
      }

      // Deshielded -> orchard or sapling or orchard+sapling to transparent, TEX, or a UA with only a
      // transparent receiver
      if (
        (from === "orchard" || from === "sapling" || from === "orchard+sapling") &&
        (resultJSON.address_kind === AddressKindEnum.transparent ||
          resultJSON.address_kind === AddressKindEnum.tex ||
          (resultJSON.address_kind === AddressKindEnum.unified &&
            resultJSON.receivers_available?.includes("transparent")))
      ) {
        return "Deshielded";
      }

      // whatever else
      return "-";
    },
    [
      totalBalance.confirmedOrchardBalance,
      totalBalance.confirmedIronwoodBalance,
      totalBalance.confirmedSaplingBalance,
      currentChainName,
    ],
  );

  useEffect(() => {
    let cancelled: boolean = false;
    (async () => {
      const levels: string[] = await Promise.all(
        recipients.map((toaddr: ToAddrClass) => getPrivacyLevel(toaddr, totalOut)),
      );
      if (!cancelled) {
        setPrivacyLevels(levels);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [getPrivacyLevel, totalOut, recipients]);

  return privacyLevels;
};

/** A privacy level as its badge; a verdict not reached yet, or not reachable, as plain text. */
export const PrivacyBadge: React.FC<{ level: string }> = ({ level }) => {
  const { t } = useI18n();
  const look = PRIVACY_LOOK[level];
  return look ? <Badge tone={look.tone}>{t(look.key)}</Badge> : <>{level}</>;
};
