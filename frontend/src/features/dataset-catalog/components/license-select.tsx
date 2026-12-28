import { Select } from "@/components/ui/form";
import { SHOELACE_SELECT_SIZES } from "@/enums";
import {
  licenseLabel,
  PUBLISH_LICENSES,
} from "@/features/dataset-catalog/utils/licenses";

type LicenseSelectProps = {
  label: string;
  value: string;
  onChange: (license: string) => void;
};

export const LicenseSelect = ({
  label,
  value,
  onChange,
}: LicenseSelectProps) => (
  <Select
    label={label}
    placeholder="Choose a license"
    size={SHOELACE_SELECT_SIZES.MEDIUM}
    defaultValue={value}
    options={PUBLISH_LICENSES.map((id) => ({
      name: licenseLabel(id),
      value: id,
    }))}
    handleChange={(id) => onChange(String(id))}
  />
);
