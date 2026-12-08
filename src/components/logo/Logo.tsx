import logo from "../../assets/img/logobig.png";
import Icon from "../ui/Icon";
import { SnowflakeIcon } from "lucide-react";
import Utils from "../../utils/utils";
import APP_VERSION from "../../version";

type LogoProps = {
  onlyVersion: boolean;
  readOnly: boolean;
};

const Logo = ({ readOnly, onlyVersion }: LogoProps) => {
  return (
    <>
      <div style={{ color: "var(--color-zingo)", fontWeight: "bold", marginTop: 5, marginBottom: 10 }}>
        Zingo PC v{APP_VERSION}
      </div>
      {!onlyVersion && (
        <div>
          <img src={logo} width="70" alt="logo" style={{ borderRadius: 5, marginRight: 10 }} />
          {readOnly && (
            <Icon
              icon={SnowflakeIcon}
              color={Utils.getCssVariable("--color-zingo")}
              style={{ width: 30, height: 30, marginBottom: 20 }}
            />
          )}
        </div>
      )}
    </>
  );
};

export default Logo;
