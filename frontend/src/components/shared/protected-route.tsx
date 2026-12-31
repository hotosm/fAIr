import { Button } from "@/components/ui/button";
import { Head } from "@/components/seo";
import { APPLICATION_ROUTES, SHARED_CONTENT } from "@/constants";
import { ShieldIcon } from "@/components/ui/icons";
import { useAuth } from "@/app/providers/auth-provider";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AUTH_PROVIDER, FRONTEND_URL } from "@/config";
import { signInWithHanko } from "@/services/hanko-sign-in";
import { Spinner } from "@/components/ui/spinner";

type ProtectedRouteProps = {
  children: React.ReactNode;
};

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children }) => {
  const { isAuthenticated, isAuthLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogin = () => {
    if (AUTH_PROVIDER === "hanko") {
      const returnTo = `${FRONTEND_URL}${location.pathname}${location.search}${location.hash}`;
      signInWithHanko(returnTo);
    } else {
      /*
       * Set the `backgroundLocation` in location state so that when we open the authentication modal we still see the current page in the background.
       */
      navigate(location, { state: { backgroundLocation: location } });
    }
  };

  if (isAuthLoading && !isAuthenticated) {
    return (
      <section
        role="status"
        aria-label="Checking your session"
        className="min-h-[80vh] flex items-center justify-center"
      >
        <Spinner />
      </section>
    );
  }

  if (!isAuthenticated) {
    return (
      <>
        <Head title="Authentication Required" />
        <section className="min-h-[80vh] flex flex-col mt-20 items-center justify-center gap-y-10">
          <div className="flex flex-col items-center justify-center gap-y-10">
            <div className="bg-gray-disabled w-[97px] h-[97px] flex items-center justify-center rounded-full p-2">
              <ShieldIcon className="w-14 h-14" />
            </div>
            <div className="flex flex-col gap-y-10">
              <h1 className="text-body-1 lg:text-title-1 font-semibold text-dark text-center">
                {SHARED_CONTENT.protectedPage.messageTitle}
              </h1>
              <p className="text-body-2base lg:text-body2 text-dark text-center">
                {SHARED_CONTENT.protectedPage.messageParagraph}
              </p>
            </div>
          </div>
          <div className="flex w-full max-w-[300px] flex-col items-center gap-4">
            <Button onClick={handleLogin} capitalize={false}>
              {SHARED_CONTENT.protectedPage.ctaButton}
            </Button>
            <Link to={APPLICATION_ROUTES.HOMEPAGE} className="text-primary">
              {SHARED_CONTENT.protectedPage.homeLink}
            </Link>
          </div>
        </section>
      </>
    );
  }
  return children;
};
