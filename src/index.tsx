import { callable, definePlugin } from "@decky/api";
import {
  ButtonItem,
  ConfirmModal,
  DialogButton,
  Navigation,
  PanelSection,
  PanelSectionRow,
  TextField,
  ToggleField,
  showModal,
} from "@decky/ui";
import { useEffect, useRef, useState } from "react";
import { QR_MODULES, QR_PATH, QR_URL } from "./qr";

interface Status {
  username: string;
  running: boolean;
  startup: boolean;
  active_state: string;
  boot_state: string;
  masked: boolean;
  transitioning: boolean;
}

interface Address {
  address: string;
  interface: string;
  family: "ipv4" | "ipv6";
  prefix: number;
  temporary: boolean;
}

interface ConnectionInfo {
  username: string;
  hostname: string;
  addresses: Address[];
  ports: number[];
  folders: { label: string; path: string }[];
  fingerprint: string;
}

interface Verification {
  verification: string | null;
  password_available: boolean;
}

interface PasswordChange {
  username: string;
  changed: boolean;
  verification_required?: boolean;
}

const getStatus = callable<[], Status>("get_status");
const getAddresses = callable<[], Address[]>("get_addresses");
const getConnectionInfo = callable<[], ConnectionInfo>("get_connection_info");
const setEnabled = callable<[boolean], Status>("set_enabled");
const setStartup = callable<[boolean], Status>("set_startup");
const verifyCurrentPassword = callable<[string], Verification>("verify_current_password");
const setPassword = callable<[string, string], PasswordChange>("set_password");

// Steam passes native input props through, but Decky's TextField type only
// declares the legacy bIsPassword flag, so these are spread in beside it.
function passwordInput(autoComplete: "current-password" | "new-password") {
  return { type: "password", autoComplete } as const;
}

function sameStatus(previous: Status | null, next: Status) {
  return previous !== null && (Object.keys(next) as (keyof Status)[])
    .every((key) => previous[key] === next[key]);
}

function sameAddresses(previous: Address[] | null, next: Address[]) {
  return previous !== null
    && previous.length === next.length
    && previous.every((item, index) => (
      item.address === next[index].address
      && item.interface === next[index].interface
      && item.family === next[index].family
      && item.prefix === next[index].prefix
      && item.temporary === next[index].temporary
    ));
}

function errorMessage(reason: unknown, fallback?: string) {
  const message = reason instanceof Error ? reason.message : typeof reason === "string" ? reason : "";
  return message || fallback || String(reason);
}

function describeSsh(status: Status | null, statusError: string) {
  if (statusError) return "SSH status is unavailable.";
  if (!status) return "Checking SSH status…";
  if (status.transitioning) return "SSH is changing state…";
  if (status.masked) return "SSH is masked in system settings.";
  return status.running ? "Remote connections are on." : "Remote connections are off.";
}

function AddressListDialog({ addresses, closeModal }: { addresses: Address[]; closeModal?: () => void }) {
  return (
    <ConfirmModal strTitle="All addresses" strOKButtonText="Back" bAlertDialog onOK={closeModal} onCancel={closeModal}>
      <div style={{ fontSize: 14, lineHeight: 1.4, overflowWrap: "anywhere" }}>
        {(["ipv4", "ipv6"] as const).map((family) => {
          const rows = addresses.filter((item) => item.family === family);
          return (
            <div key={family} style={{ marginBottom: 12 }}>
              <strong>{family === "ipv4" ? "IPv4" : "IPv6"} addresses</strong>
              <br />
              {rows.length ? rows.map((item) => (
                <span key={`${item.interface}-${item.address}`}>
                  {item.interface}: <code>{item.address}/{item.prefix}</code>
                  {item.temporary && <span style={{ opacity: 0.7 }}> — temporary, rotates</span>}
                  <br />
                </span>
              )) : <span style={{ opacity: 0.7 }}>None</span>}
            </div>
          );
        })}
      </div>
    </ConfirmModal>
  );
}

function InstructionsDialog({ closeParent, closeModal }: { closeParent?: () => void; closeModal?: () => void }) {
  // The QR code sits on a white square with a 4-module margin, whatever the theme.
  const size = QR_MODULES + 8;
  return (
    <ConfirmModal strTitle="How do I connect?" strOKButtonText="Back" bAlertDialog onOK={closeModal} onCancel={closeModal}>
      <div style={{ fontSize: 14, lineHeight: 1.4, textAlign: "center" }}>
        <svg viewBox={`-4 -4 ${size} ${size}`} width="190" height="190"
          role="img" aria-label="QR code linking to the mounting instructions">
          <rect x={-4} y={-4} width={size} height={size} fill="#ffffff" />
          <path d={QR_PATH} stroke="#000000" strokeWidth={1} fill="none" shapeRendering="crispEdges" />
        </svg>
        <p style={{ margin: "8px 0", fontSize: 12 }}>Scan with your phone, or open it here:</p>
        <DialogButton
          style={{ fontSize: 12, padding: "6px 10px", overflowWrap: "anywhere" }}
          onClick={() => {
            // Open the page in Steam's browser without leaving Game Mode. Both dialogs
            // close first; the one behind can only close once this one has, a tick later.
            closeModal?.();
            setTimeout(() => {
              closeParent?.();
              Navigation.NavigateToExternalWeb(QR_URL);
            }, 0);
          }}
        >
          {QR_URL}
        </DialogButton>
      </div>
    </ConfirmModal>
  );
}

function ConnectionDetails({ info, closeModal }: { info: ConnectionInfo; closeModal?: () => void }) {
  const { addresses } = info;
  // Rotating addresses are left out here; "All addresses" still lists them.
  const listed = (family: "ipv4" | "ipv6") => addresses
    .filter((item) => item.family === family && !item.temporary)
    .map((item) => `${item.address} (${item.interface})`)
    .join(", ");
  const ipv4 = listed("ipv4");
  const ipv6 = listed("ipv6");
  const buttonStyle = { fontSize: 13, padding: "6px 10px" };
  return (
    <>
      <p style={{ margin: "8px 0" }}>
        {addresses.length ? (
          <>
            {ipv4 && <><strong>IPv4:</strong> {ipv4}<br /></>}
            {ipv6 && <><strong>IPv6:</strong> {ipv6}<br /></>}
            {!ipv4 && !ipv6 && (
              <><strong>Address:</strong> {info.hostname} — only temporary addresses found; open All addresses.<br /></>
            )}
          </>
        ) : (
          <><strong>Address:</strong> {info.hostname} — no network address found; check your network.<br /></>
        )}
        <strong>Port:</strong> {info.ports.join(", ")}{" "}
        <span style={{ marginLeft: 16 }}><strong>Username:</strong> {info.username}</span>
      </p>
      <p style={{ margin: "8px 0" }}>
        <strong>Remote folder:</strong>
        <br />
        {info.folders.map((folder) => (
          <span key={folder.path}>{folder.label}: <code>{folder.path}</code><br /></span>
        ))}
      </p>
      <p style={{ margin: "8px 0" }}>
        <strong>SSH fingerprint (Ed25519):</strong>
        <br />
        <code style={{ fontSize: 12 }}>{info.fingerprint}</code>
      </p>
      <p style={{ margin: "8px 0" }}>Compare this fingerprint when prompted, then enter your Deck password.</p>
      {/* Each button opens its own dialog, so this one stays short enough not to scroll. */}
      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        {addresses.length > 0 && (
          <DialogButton style={buttonStyle} onClick={() => showModal(<AddressListDialog addresses={addresses} />)}>
            All addresses
          </DialogButton>
        )}
        <DialogButton style={buttonStyle} onClick={() => showModal(<InstructionsDialog closeParent={closeModal} />)}>
          How do I connect?
        </DialogButton>
      </div>
    </>
  );
}

function ConnectionDialog({ closeModal }: { closeModal?: () => void }) {
  const [info, setInfo] = useState<ConnectionInfo | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void getConnectionInfo().then(
      (result) => {
        if (active) setInfo(result);
      },
      (reason) => {
        if (active) {
          setError(errorMessage(
            reason,
            "Could not load connection details. Enable SSH and check your network, then reopen this dialog.",
          ));
        }
      },
    );
    return () => { active = false; };
  }, []);
  return (
    <ConfirmModal
      strTitle="Connection details"
      strDescription="Use these details to connect over SSH or mount your Deck from a computer on the same network."
      strOKButtonText="Close"
      bAlertDialog
      onOK={closeModal}
      onCancel={closeModal}
    >
      <div style={{ fontSize: 14, lineHeight: 1.4, overflowWrap: "anywhere" }}>
        {error ? (
          <p role="alert">{error}</p>
        ) : info ? (
          <ConnectionDetails info={info} closeModal={closeModal} />
        ) : (
          <p role="status">Loading connection details…</p>
        )}
      </div>
    </ConfirmModal>
  );
}

interface PasswordDialogProps {
  username: string;
  onChanged: (username: string) => void;
  closeModal?: () => void;
}

function PasswordDialog({ username, onChanged, closeModal }: PasswordDialogProps) {
  const [verification, setVerification] = useState<string | null>(null);
  const [password, updatePassword] = useState("");
  const [confirmation, updateConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const mounted = useRef(false);
  // The dialog first verifies the current password, then asks for the new one.
  const verifying = verification === null;
  const invalid = verifying ? password.length === 0 : password.trim().length === 0 || password !== confirmation;
  const mismatch = !verifying && confirmation.length > 0 && password !== confirmation;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function dismiss() {
    if (!inFlight.current) closeModal?.();
  }

  async function submitPassword() {
    if (inFlight.current || invalid) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    // Clear both fields immediately, including when the system rejects a change.
    const value = password;
    updatePassword("");
    updateConfirmation("");
    try {
      if (verification === null) {
        const result = await verifyCurrentPassword(value);
        if (!mounted.current) return;
        if (result.verification) {
          setVerification(result.verification);
        } else if (result.password_available) {
          setError("The current password is incorrect. Try again.");
        } else {
          setError("This account has no usable password. Open a terminal in Desktop Mode and run passwd to set one first.");
        }
        return;
      }
      const result = await setPassword(value, verification);
      if (mounted.current && result.verification_required) {
        setVerification(null);
        setError("Verify your current password again before making this change.");
        return;
      }
      if (!result.changed) throw new Error("Password change was not confirmed.");
      if (mounted.current) {
        onChanged(result.username);
        closeModal?.();
      }
    } catch {
      // Do not show the RPC error itself: it could include the request, and so the password.
      if (mounted.current) {
        setVerification(null);
        setError(verifying
          ? "The system could not verify the password. Try again."
          : "The system could not update the password. If the request timed out, check which password works before retrying.");
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  let okText = verifying ? "Continue" : "Save password";
  if (busy) okText = verifying ? "Verifying…" : "Saving…";
  const notice = busy
    ? (verifying ? "Verifying password…" : "Updating password…")
    : error || (mismatch ? "The passwords do not match." : "");

  return (
    <ConfirmModal
      strTitle={verifying ? "Verify current password" : "Change password"}
      strDescription={verifying
        ? <>Enter the current Linux password for <strong>{username}</strong> to continue.</>
        : <>Changes the Linux password for <strong>{username}</strong>, used by SSH and sudo.</>}
      strOKButtonText={okText}
      strCancelButtonText="Cancel"
      bOKDisabled={busy || invalid}
      bCancelDisabled={busy}
      bDisableBackgroundDismiss={busy}
      bHideCloseIcon={busy}
      onOK={submitPassword}
      onCancel={dismiss}
    >
      {/* closeModal stays with this component, so Steam only closes it after a successful save. */}
      <div style={{ marginTop: 16 }}>
        <TextField
          {...passwordInput(verifying ? "current-password" : "new-password")}
          key={verifying ? "current" : "new"}
          label={verifying ? "Current password" : "New password"}
          bIsPassword
          bShowCopyAction={false}
          value={password}
          disabled={busy}
          onChange={(event) => updatePassword(event.target.value)}
        />
      </div>
      {!verifying && (
        <div style={{ marginTop: 16 }}>
          <TextField
            {...passwordInput("new-password")}
            label="Confirm password"
            bIsPassword
            bShowCopyAction={false}
            value={confirmation}
            disabled={busy}
            onChange={(event) => updateConfirmation(event.target.value)}
          />
        </div>
      )}
      {notice && (
        <div role={error || mismatch ? "alert" : "status"} style={{ fontSize: 14, lineHeight: 1.5, marginTop: 16 }}>
          {notice}
        </div>
      )}
    </ConfirmModal>
  );
}

function AddressSummary({ addresses, error }: { addresses: Address[] | null; error: string }) {
  const style = { fontSize: 13, lineHeight: 1.5, overflowWrap: "anywhere" as const };
  if (error) {
    return <div role="status" style={{ ...style, opacity: 0.7 }}>{error}</div>;
  }
  if (addresses === null) {
    return <div role="status" style={{ ...style, opacity: 0.7 }}>Checking network…</div>;
  }
  if (!addresses.length) {
    return <div style={{ ...style, opacity: 0.7 }}>No network address found.</div>;
  }
  const stable = addresses.filter((item) => !item.temporary);
  const shown = stable.length ? stable : addresses;
  const hiddenCount = addresses.length - shown.length;
  return (
    <div style={style}>
      {shown.map((item) => (
        <div key={`${item.interface}-${item.address}`}>
          <strong>{item.interface}:</strong> <code>{item.address}</code>
          {item.temporary && <span style={{ opacity: 0.7 }}> (temporary)</span>}
        </div>
      ))}
      {hiddenCount > 0 && (
        <div style={{ fontSize: 12, opacity: 0.7 }}>
          +{hiddenCount} temporary in Connection details
        </div>
      )}
    </div>
  );
}

function Content() {
  const [status, setStatus] = useState<Status | null>(null);
  const [addresses, setAddresses] = useState<Address[] | null>(null);
  const [addressError, setAddressError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [statusError, setStatusError] = useState("");
  const [message, setMessage] = useState("");
  const inFlight = useRef(false);
  const revision = useRef(0);
  const mounted = useRef(false);

  // Poll systemd and network addresses every 5 seconds, so external changes show up.
  useEffect(() => {
    let active = true;
    let reading = false;
    mounted.current = true;
    async function refresh() {
      if (inFlight.current || reading) return;
      reading = true;
      const startedAtRevision = revision.current;
      try {
        try {
          const next = await getStatus();
          if (active && revision.current === startedAtRevision) {
            setStatus((previous) => sameStatus(previous, next) ? previous : next);
            setStatusError("");
          }
        } catch (reason) {
          if (active && revision.current === startedAtRevision) {
            // Retain the last switch positions, but disable them until status recovers.
            setStatusError(errorMessage(reason));
          }
        }
        try {
          const nextAddresses = await getAddresses();
          if (active) {
            setAddresses((previous) => sameAddresses(previous, nextAddresses) ? previous : nextAddresses);
            setAddressError("");
          }
        } catch (reason) {
          if (active) {
            setAddressError(errorMessage(reason, "Could not read network addresses."));
          }
        }
      } finally {
        reading = false;
      }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => {
      active = false;
      mounted.current = false;
      window.clearInterval(timer);
    };
  }, []);

  async function changeSwitch(kind: "running" | "startup", enabled: boolean) {
    if (inFlight.current) return;
    inFlight.current = true;
    // A status read that started before this change must not overwrite its result.
    revision.current += 1;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const next = await (kind === "running" ? setEnabled(enabled) : setStartup(enabled));
      if (mounted.current) {
        setStatus(next);
        setStatusError("");
      }
    } catch (reason) {
      if (mounted.current) {
        setError(errorMessage(reason));
        // A failed command may have partly changed the system, so read the state
        // again instead of leaving a stale switch.
        try {
          const next = await getStatus();
          if (mounted.current) {
            setStatus(next);
            setStatusError("");
          }
        } catch {
          if (mounted.current) setStatus(null);
        }
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  function openPasswordDialog() {
    setError("");
    setMessage("");
    showModal(
      <PasswordDialog
        username={status?.username ?? "your Deck account"}
        onChanged={(username) => {
          if (mounted.current) setMessage(`Password updated for ${username}.`);
        }}
      />,
    );
  }

  const loading = !status && !statusError;
  const disabled = busy || !status || !!statusError || status.transitioning;
  const notice = busy ? "Applying change…" : error || statusError || message;
  return (
    <>
      <PanelSection title="SETTINGS">
        <PanelSectionRow>
          <ToggleField
            label="SSH enabled"
            description={describeSsh(status, statusError)}
            checked={status?.running ?? false}
            disabled={disabled || (status?.masked && !status.running)}
            onChange={(enabled) => void changeSwitch("running", enabled)}
          />
        </PanelSectionRow>
        <PanelSectionRow>
          <ToggleField
            label="Start at boot"
            description="Start SSH when the Deck turns on. This does not change whether SSH is running now."
            checked={status?.startup ?? false}
            disabled={disabled || (status?.masked && !status.startup)}
            onChange={(enabled) => void changeSwitch("startup", enabled)}
          />
        </PanelSectionRow>
        <PanelSectionRow>
          <ButtonItem layout="below" disabled={busy || loading} onClick={openPasswordDialog}>
            Change password
          </ButtonItem>
        </PanelSectionRow>
        <PanelSectionRow>
          <ButtonItem layout="below" disabled={busy || loading} onClick={() => showModal(<ConnectionDialog />)}>
            Connection details
          </ButtonItem>
        </PanelSectionRow>
        {status?.active_state === "failed" && (
          <PanelSectionRow>
            <div role="status">SSH failed to start. Check its service status in Desktop Mode.</div>
          </PanelSectionRow>
        )}
      </PanelSection>
      <PanelSection title="IP ADDRESSES">
        <PanelSectionRow>
          <AddressSummary addresses={addresses} error={addressError} />
        </PanelSectionRow>
      </PanelSection>
      {notice && (
        <PanelSection>
          <PanelSectionRow>
            <div
              role={error || statusError ? "alert" : "status"}
              style={{ fontSize: 13, lineHeight: 1.5, overflowWrap: "anywhere" }}
            >
              {notice}
            </div>
          </PanelSectionRow>
        </PanelSection>
      )}
    </>
  );
}

export default definePlugin(() => ({
  name: "SSH Switch",
  content: <Content />,
  icon: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="1em" height="1em" aria-hidden="true">
      <path d="m4 5 6 6-6 6M13 18h7" />
    </svg>
  ),
}));
