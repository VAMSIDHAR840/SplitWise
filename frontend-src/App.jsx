import React, { useCallback, useEffect, useState } from "react";
import {
  createGroup,
  getCurrentUser,
  getGroupInviteLinkDetails,
  getMyGroups,
  login,
  register,
  acceptGroupInviteLink,
  requestPasswordReset,
  resetPassword,
} from "./api";
import GroupPage from "./GroupPage";
import InvitationsBell from "./InvitationsBell";
import { disconnectSocket } from "./socket";

function ThemeToggle({ theme, onToggle, className = "" }) {
  const nextTheme = theme === "light" ? "dark" : "light";

  return (
    <button
      className={`secondary-button theme-toggle ${className}`.trim()}
      type="button"
      aria-label={`Switch to ${nextTheme} mode`}
      aria-pressed={theme === "dark"}
      title={`Switch to ${nextTheme} mode`}
      onClick={onToggle}
    >
      {theme === "light" ? (
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="M20.5 15.5A8.5 8.5 0 0 1 8.5 3.5 8.5 8.5 0 1 0 20.5 15.5Z" />
        </svg>
      ) : (
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" />
        </svg>
      )}
    </button>
  );
}

export default function App() {
  const [theme, setTheme] = useState(() =>
    localStorage.getItem("splitwise-theme") === "dark" ? "dark" : "light"
  );
  const [inviteToken, setInviteToken] = useState(() => {
    const match = window.location.pathname.match(/^\/join\/([A-Za-z0-9_-]+)\/?$/);
    return match?.[1] || "";
  });
  const [resetToken, setResetToken] = useState(() => {
    const match = window.location.pathname.match(/^\/reset-password\/([A-Za-z0-9]+)\/?$/);
    return match?.[1] || "";
  });
  const [inviteDetails, setInviteDetails] = useState(null);
  const [inviteError, setInviteError] = useState("");
  const [joiningInvite, setJoiningInvite] = useState(false);
  const [user, setUser] = useState(null);
  const [groups, setGroups] = useState([]);
  const [activeGroupId, setActiveGroupId] = useState("");
  const [groupsMenuOpen, setGroupsMenuOpen] = useState(false);
  const [settleUpOpen, setSettleUpOpen] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [isRegistering, setIsRegistering] = useState(false);
  const [isForgotPassword, setIsForgotPassword] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordResetNotice, setPasswordResetNotice] = useState("");
  const [passwordResetBusy, setPasswordResetBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [error, setError] = useState("");
  const activeGroup = groups.find((group) => group._id === activeGroupId);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("splitwise-theme", theme);
  }, [theme]);

  const loadGroups = useCallback(async () => {
    try {
      const myGroups = await getMyGroups();
      setGroups(myGroups);
      setActiveGroupId((current) =>
        myGroups.some((group) => group._id === current)
          ? current
          : myGroups[0]?._id || ""
      );
    } catch (err) {
      setError(err.response?.data?.message || "Could not load your groups");
    }
  }, []);

  useEffect(() => {
    if (resetToken || !localStorage.getItem("token")) {
      setCheckingSession(false);
      return;
    }

    let active = true;
    getCurrentUser()
      .then(({ user: currentUser }) => {
        if (active) setUser(currentUser);
      })
      .catch((err) => {
        localStorage.removeItem("token");
        if (active) {
          setError(err.response?.data?.message || "Your session has expired");
        }
      })
      .finally(() => {
        if (active) setCheckingSession(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (user) {
      loadGroups();
    } else {
      setGroups([]);
      setActiveGroupId("");
    }
  }, [user, loadGroups]);

  useEffect(() => {
    setSettleUpOpen(false);
  }, [activeGroupId]);

  useEffect(() => {
    if (!inviteToken) return undefined;

    let active = true;
    getGroupInviteLinkDetails(inviteToken)
      .then((details) => {
        if (active) setInviteDetails(details);
      })
      .catch((err) => {
        if (active) {
          setInviteError(err.response?.data?.message || "This invite link is invalid or expired");
        }
      });

    return () => {
      active = false;
    };
  }, [inviteToken]);

  useEffect(() => {
    if (!user || !inviteToken) return undefined;

    let active = true;
    setJoiningInvite(true);
    setInviteError("");
    acceptGroupInviteLink(inviteToken)
      .then(async (group) => {
        if (!active) return;
        window.history.replaceState({}, "", "/");
        setInviteDetails(null);
        await loadGroups();
        if (active) {
          setActiveGroupId(group._id);
          setInviteToken("");
        }
      })
      .catch((err) => {
        if (active) {
          setInviteError(err.response?.data?.message || "Could not join this group");
        }
      })
      .finally(() => {
        if (active) setJoiningInvite(false);
      });

    return () => {
      active = false;
    };
  }, [user, inviteToken, loadGroups]);

  const handleAuth = async (event) => {
    event.preventDefault();
    setError("");

    try {
      const result = isRegistering
        ? await register({ name, email, password })
        : await login({ email, password });
      localStorage.setItem("token", result.token);
      setUser(result.user);
    } catch (err) {
      setError(err.response?.data?.message || "Could not sign in");
    } finally {
      setName("");
      setEmail("");
      setPassword("");
      setShowPassword(false);
    }
  };

  const handleForgotPassword = async (event) => {
    event.preventDefault();
    setError("");
    setPasswordResetNotice("");
    setPasswordResetBusy(true);

    try {
      const result = await requestPasswordReset(email);
      setPasswordResetNotice(result.message);
    } catch (err) {
      setError(err.response?.data?.message || "Could not request a password reset");
    } finally {
      setPasswordResetBusy(false);
    }
  };

  const handleResetPassword = async (event) => {
    event.preventDefault();
    setError("");
    setPasswordResetNotice("");
    if (password !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    setPasswordResetBusy(true);
    try {
      const result = await resetPassword(resetToken, password);
      localStorage.removeItem("token");
      disconnectSocket();
      setUser(null);
      setResetToken("");
      setPassword("");
      setConfirmPassword("");
      setIsRegistering(false);
      setIsForgotPassword(false);
      setPasswordResetNotice(result.message);
      window.history.replaceState({}, "", "/");
    } catch (err) {
      setError(err.response?.data?.message || "Could not reset password");
    } finally {
      setPasswordResetBusy(false);
    }
  };

  const handleCreateGroup = async (event) => {
    event.preventDefault();
    setError("");

    try {
      const group = await createGroup(groupName);
      setGroupName("");
      await loadGroups();
      setActiveGroupId(group._id);
      setGroupsMenuOpen(false);
    } catch (err) {
      setError(err.response?.data?.message || "Could not create group");
    }
  };

  const handleLogout = () => {
    localStorage.removeItem("token");
    disconnectSocket();
    setUser(null);
    setError("");
    setName("");
    setEmail("");
    setPassword("");
    setShowPassword(false);
  };

  if (resetToken) {
    return (
      <main className="auth-shell">
        <ThemeToggle
          theme={theme}
          className="auth-theme-toggle"
          onToggle={() => setTheme((current) => current === "light" ? "dark" : "light")}
        />
        <section className="card auth-card">
          <p className="eyebrow">SPLITWISE</p>
          <h1>Choose a new password</h1>
          <p className="muted">Your reset link can only be used once.</p>
          <form className="stack" onSubmit={handleResetPassword}>
            <label>
              New password
              <input
                type="password"
                minLength={6}
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </label>
            <label>
              Confirm new password
              <input
                type="password"
                minLength={6}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
              />
            </label>
            {error && <p className="error" role="alert">{error}</p>}
            <button type="submit" disabled={passwordResetBusy}>
              {passwordResetBusy ? "Saving…" : "Reset password"}
            </button>
          </form>
          <button
            className="text-button"
            type="button"
            onClick={() => {
              setResetToken("");
              setPassword("");
              setConfirmPassword("");
              setError("");
              window.history.replaceState({}, "", "/");
            }}
          >
            Back to sign in
          </button>
        </section>
      </main>
    );
  }

  if (checkingSession) {
    return <main className="shell"><p className="muted">Checking your session…</p></main>;
  }

  if (!user) {
    return (
      <main className="auth-shell">
        <ThemeToggle
          theme={theme}
          className="auth-theme-toggle"
          onToggle={() => setTheme((current) => current === "light" ? "dark" : "light")}
        />
        <section className="card auth-card">
          <p className="eyebrow">SPLITWISE</p>
          <h1>{isForgotPassword ? "Reset your password" : "Share expenses, simply."}</h1>
          <p className="muted">
            {isForgotPassword
              ? "Enter the email address linked to your account."
              : "Sign in to manage your groups and settle up."}
          </p>
          {passwordResetNotice && (
            <p className="invite-note" role="status">{passwordResetNotice}</p>
          )}
          {inviteToken && (
            <p className={inviteError ? "error" : "invite-note"} role={inviteError ? "alert" : "status"}>
              {inviteError ||
                (inviteDetails
                  ? `You are invited to join ${inviteDetails.group.name}. Sign in or register to join.`
                  : "Checking your group invitation…")}
            </p>
          )}
          {isForgotPassword ? (
            <>
              <form className="stack" onSubmit={handleForgotPassword}>
                <label>
                  Email
                  <input
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                  />
                </label>
                {error && <p className="error" role="alert">{error}</p>}
                <button type="submit" disabled={passwordResetBusy}>
                  {passwordResetBusy ? "Sending…" : "Send reset link"}
                </button>
              </form>
              <button
                className="text-button"
                type="button"
                onClick={() => {
                  setIsForgotPassword(false);
                  setPasswordResetNotice("");
                  setError("");
                }}
              >
                Back to sign in
              </button>
            </>
          ) : (
            <>
              <form className="stack" onSubmit={handleAuth}>
                {isRegistering && (
                  <label>
                    Name
                    <input value={name} onChange={(event) => setName(event.target.value)} required />
                  </label>
                )}
                <label>
                  Email
                  <input
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                  />
                </label>
                <div className="password-field-group">
                  <label htmlFor="auth-password">Password</label>
                  <div className="password-field">
                    <input
                      id="auth-password"
                      type={showPassword ? "text" : "password"}
                      minLength={6}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      required
                    />
                    <button
                      className="password-toggle"
                      type="button"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      aria-pressed={showPassword}
                      onClick={() => setShowPassword((visible) => !visible)}
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
                        <circle cx="12" cy="12" r="3" />
                        {showPassword && <path d="m3 3 18 18" />}
                      </svg>
                    </button>
                  </div>
                </div>
                {error && <p className="error" role="alert">{error}</p>}
                <button type="submit">{isRegistering ? "Create account" : "Sign in"}</button>
              </form>
              {!isRegistering && (
                <button
                  className="text-button"
                  type="button"
                  onClick={() => {
                    setIsForgotPassword(true);
                    setPasswordResetNotice("");
                    setError("");
                  }}
                >
                  Forgot password?
                </button>
              )}
              <button
                className="text-button"
                type="button"
                onClick={() => {
                  setIsRegistering((value) => !value);
                  setName("");
                  setEmail("");
                  setPassword("");
                  setShowPassword(false);
                  setPasswordResetNotice("");
                  setError("");
                }}
              >
                {isRegistering ? "Already have an account? Sign in" : "New here? Create an account"}
              </button>
            </>
          )}
        </section>
      </main>
    );
  }

  return (
    <main className="shell">
      <header className="topbar">
        <div className="topbar-heading">
          <div>
            <p className="eyebrow">SPLITWISE</p>
            <h1>Good to see you, {user.name}</h1>
          </div>
          <ThemeToggle
            theme={theme}
            onToggle={() => setTheme((current) => current === "light" ? "dark" : "light")}
          />
        </div>
        <div className="topbar-actions">
          <button
            type="button"
            disabled={!activeGroupId}
            onClick={() => setSettleUpOpen((open) => !open)}
          >
            {settleUpOpen ? "Close settle up" : "Settle up"}
          </button>
          <div className="group-switcher">
            <button
              className="group-switcher-toggle secondary-button"
              type="button"
              aria-controls="group-switcher-menu"
              aria-expanded={groupsMenuOpen}
              onClick={() => setGroupsMenuOpen((open) => !open)}
            >
              <span className="group-switcher-name">{activeGroup?.name || "Your groups"}</span>
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
                <path d="m5 7.5 5 5 5-5" />
              </svg>
            </button>
            {groupsMenuOpen && (
              <div className="group-switcher-menu" id="group-switcher-menu">
                <h2>Your groups</h2>
                {groups.length ? (
                  <ul>
                    {groups.map((group) => (
                      <li key={group._id}>
                        <button
                          className={`group-option${group._id === activeGroupId ? " selected" : ""}`}
                          type="button"
                          onClick={() => {
                            setActiveGroupId(group._id);
                            setGroupsMenuOpen(false);
                          }}
                        >
                          {group.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">No groups yet. Create one below.</p>
                )}
                <form className="create-group" onSubmit={handleCreateGroup}>
                  <input
                    aria-label="New group name"
                    placeholder="New group name"
                    value={groupName}
                    onChange={(event) => setGroupName(event.target.value)}
                    required
                  />
                  <button type="submit">Create</button>
                </form>
              </div>
            )}
          </div>
          <InvitationsBell
            onAccepted={(group) => {
              loadGroups();
              if (group?._id) setActiveGroupId(group._id);
              setGroupsMenuOpen(false);
            }}
          />
          <button className="secondary-button" type="button" onClick={handleLogout}>
            Sign out
          </button>
        </div>
      </header>

      {error && <p className="error" role="alert">{error}</p>}
      {inviteToken && (
        <p className={inviteError ? "error" : "invite-note"} role={inviteError ? "alert" : "status"}>
          {joiningInvite
            ? "Joining the invited group…"
            : inviteError || `Joining ${inviteDetails?.group.name || "the invited group"}…`}
        </p>
      )}
      <section className="workspace">
        <section className="card group-content">
          {activeGroupId ? (
            <GroupPage
              key={activeGroupId}
              groupId={activeGroupId}
              currentUser={user}
              settleUpOpen={settleUpOpen}
              onCloseSettleUp={() => setSettleUpOpen(false)}
            />
          ) : (
            <div className="empty-state">
              <h2>No group selected</h2>
              <p className="muted">Create a group or accept an invitation to get started.</p>
            </div>
          )}
        </section>
      </section>
    </main>
  );
}
