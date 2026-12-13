import { useEffect, useRef, useState } from "react";
import AdminTheatreManagement from "./AdminTheatreManagement";
import {
  authenticateOwnerDevice,
  getGoogleLoginChallenge,
  getOwnerDeviceStatus,
  loadGoogleIdentityServices,
  loginOwnerWithGoogle,
  registerOwnerDevice,
} from "../services/adminAuthApi";

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() || "";

export default function AdminSecurityGate() {
  const googleButtonRef = useRef(null);
  const [googleChallengeVersion, setGoogleChallengeVersion] = useState(0);
  const [ownerToken, setOwnerToken] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [deviceEnrolled, setDeviceEnrolled] = useState(null);
  const [enrollmentCode, setEnrollmentCode] = useState("");
  const [adminSession, setAdminSession] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    if (!GOOGLE_CLIENT_ID) {
      setError("Owner Google sign-in is not configured in the frontend build.");
      return () => { active = false; };
    }

    async function initializeGoogleSignIn() {
      await loadGoogleIdentityServices();
      const challenge = await getGoogleLoginChallenge();
      if (!active || !googleButtonRef.current) return;

      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        nonce: challenge.nonce,
        auto_select: false,
        callback: async ({ credential }) => {
          setLoading(true);
          setError("");
          try {
            const result = await loginOwnerWithGoogle(
              credential,
              challenge.challengeId,
            );
            const status = await getOwnerDeviceStatus(result.token);
            setOwnerToken(result.token);
            setOwnerName(result.user.name);
            setDeviceEnrolled(status.enrolled);
          } catch (loginError) {
            setError(loginError instanceof Error
              ? loginError.message
              : "Owner Google sign-in was not accepted.");
            setGoogleChallengeVersion((version) => version + 1);
          } finally {
            setLoading(false);
          }
        },
      });
      window.google.accounts.id.renderButton(googleButtonRef.current, {
        theme: "filled_black",
        size: "large",
        shape: "rectangular",
        text: "signin_with",
        width: 280,
      });
    }

    initializeGoogleSignIn().catch((loadError) => {
      if (active) {
        setError(loadError instanceof Error
          ? loadError.message
          : "Google sign-in is unavailable.");
      }
    });

    return () => {
      active = false;
      if (googleButtonRef.current) googleButtonRef.current.replaceChildren();
    };
  }, [googleChallengeVersion]);

  async function enrollDevice(event) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const session = await registerOwnerDevice(ownerToken, enrollmentCode.trim());
      setAdminSession(session);
      setEnrollmentCode("");
    } catch (enrollmentError) {
      setError(enrollmentError instanceof Error
        ? enrollmentError.message
        : "This laptop could not be enrolled.");
    } finally {
      setLoading(false);
    }
  }

  async function verifyDevice() {
    setLoading(true);
    setError("");
    try {
      setAdminSession(await authenticateOwnerDevice(ownerToken));
    } catch (deviceError) {
      setError(deviceError instanceof Error
        ? deviceError.message
        : "Windows Hello could not verify this laptop.");
    } finally {
      setLoading(false);
    }
  }

  function signOut() {
    setAdminSession(null);
    setOwnerToken("");
    setOwnerName("");
    setDeviceEnrolled(null);
    setEnrollmentCode("");
    setError("");
    setGoogleChallengeVersion((version) => version + 1);
  }

  if (adminSession) {
    return (
      <div className="owner-admin-shell">
        <div className="owner-admin-session">
          <span>Owner session · {ownerName}</span>
          <button type="button" className="button button-subtle" onClick={signOut}>
            End admin session
          </button>
        </div>
        <AdminTheatreManagement adminSession={adminSession} />
      </div>
    );
  }

  return (
    <main className="auth-page auth-page-single owner-admin-gate">
      <section className="auth-card auth-card-recovery">
        <span className="section-kicker">OWNER ADMINISTRATION</span>
        <h2>Verify the owner and registered laptop.</h2>
        <p>
          Admin access requires the configured Google account and the
          Windows Hello credential enrolled for this laptop.
        </p>

        {!ownerToken && (
          <>
            <div className="owner-admin-google-button" ref={googleButtonRef} />
            {loading && <p role="status">Verifying the owner account...</p>}
          </>
        )}

        {ownerToken && deviceEnrolled === false && (
          <form className="owner-admin-enrollment" onSubmit={enrollDevice}>
            <label htmlFor="owner-device-code">One-time owner enrollment code</label>
            <input
              id="owner-device-code"
              type="password"
              value={enrollmentCode}
              onChange={(event) => setEnrollmentCode(event.target.value)}
              autoComplete="one-time-code"
              required
            />
            <p>
              Enter the code created through the private owner recovery
              procedure, then approve Windows Hello.
            </p>
            <button
              className="button button-primary"
              type="submit"
              disabled={loading || enrollmentCode.trim().length < 32}
            >
              {loading ? "Enrolling laptop..." : "Enroll this Windows laptop"}
            </button>
          </form>
        )}

        {ownerToken && deviceEnrolled === true && (
          <div className="owner-admin-device-check">
            <p>Owner account verified. Confirm Windows Hello on the registered laptop.</p>
            <button
              className="button button-primary"
              type="button"
              onClick={verifyDevice}
              disabled={loading}
            >
              {loading ? "Verifying laptop..." : "Verify this laptop"}
            </button>
          </div>
        )}

        {error && <p className="auth-inline-error" role="alert">{error}</p>}
      </section>
    </main>
  );
}
