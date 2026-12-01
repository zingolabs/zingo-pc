import { ValueTransferStatusEnum } from "../../appstate";

type BalanceBlockProps = {
  zecValue: number;
  zecValueConfirmed?: number;
  usdValue: string;
  usdValueConfirmed?: string;
  currencyName: string;
  status?: ValueTransferStatusEnum | "";
  topLabel?: string;
  tooltip?: string;
  /** Makes the fiat value a pill that opens the currency picker. */
  onFiatClick?: () => void;
};

export default BalanceBlockProps;
