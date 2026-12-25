import styles from "./switch.module.css";
import { cn } from "@/utils";
import { SlSwitch } from "@shoelace-style/shoelace/dist/react";

type SwitchProps = {
  disabled?: boolean;
  handleSwitchChange: (args: any) => void;
  checked: boolean;
  children?: React.ReactNode;
};
const Switch: React.FC<SwitchProps> = ({
  checked,
  disabled,
  handleSwitchChange,
  children,
}) => {
  return (
    <SlSwitch
      checked={checked}
      disabled={disabled}
      onSlChange={handleSwitchChange}
      className={cn(`${styles.customSwitch} ${checked && styles.checked}`)}
    >
      {children}
    </SlSwitch>
  );
};

export default Switch;
