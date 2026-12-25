import { cn } from "@/utils";
import { TBadgeVariants } from "@/types";

type BadgeProps = {
  variant: TBadgeVariants;
  children: React.ReactNode;
  rounded?: boolean;
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  className?: string;
  /** Lets the keyboard open a tooltip around the badge. */
  focusable?: boolean;
};

const Badge: React.FC<BadgeProps> = ({
  variant,
  children,
  rounded = false,
  onClick,
  className,
  focusable = false,
}) => {
  const Element = onClick || focusable ? "button" : "span";
  const variants = {
    green: "text-green-primary bg-green-secondary",
    blue: "text-[#0065D0] bg-[#E2F7FF]",
    red: "text-[#D3180C] bg-[#FFE5E5]",
    yellow: "text-amber-700 bg-[#FFF8E6]",
    default: "bg-[#F0EFEF] text-dark",
  };
  return (
    <Element
      className={cn(
        `inline-flex h-8 w-fit items-center justify-center ${variants[variant]} ${rounded ? "rounded-full p-2" : "rounded-2xl py-1 px-3 "} ${className}`,
      )}
      onClick={onClick}
    >
      <span className="font-medium capitalize text-body-3 flex items-center justify-center">
        {children}
      </span>
    </Element>
  );
};

export default Badge;
