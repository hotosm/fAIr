import { isUnder } from "@/components/layouts/navbar/hooks/use-navbar-state";
import styles from "@/components/layouts/navbar/navbar.module.css";
import { Link } from "@/components/ui/link";
import { navLinks } from "@/constants/general";
import { useLocation } from "react-router-dom";

type NavBarLinksProps = {
  className: string;
  setOpen?: (arg: boolean) => void;
};

export const NavBarLinks: React.FC<NavBarLinksProps> = ({
  className,
  setOpen,
}) => {
  const location = useLocation();

  const isLinkActive = (link: (typeof navLinks)[number]) =>
    isUnder(location.pathname, link.href);

  const visibleLinks = navLinks.filter(
    (link) => link.href !== "" && link.active,
  );

  return (
    <ul className={className}>
      {visibleLinks.map((link, id) => (
        <li
          key={`navbar-item-${id}`}
          onClick={() => setOpen?.(false)}
          className={`${styles.navLinkItem} ${isLinkActive(link) ? styles.activeLink : ""}`}
        >
          <Link
            href={link.href}
            title={link.title}
            nativeAnchor={false}
            className="capitalize"
          >
            {link.title}
          </Link>
        </li>
      ))}
    </ul>
  );
};
