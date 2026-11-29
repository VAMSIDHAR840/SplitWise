import React, { useCallback, useEffect, useState } from "react";
import {
  createGroup,
  getCurrentUser,
  getGroupInviteLinkDetails,
  getMyGroups,
  login,
  register,
  acceptGroupInviteLink,
} from "./api";
import GroupPage from "./GroupPage";
import InvitationsBell from "./InvitationsBell";
import { disconnectSocket } from "./socket";

export default function App() {
  const [inviteToken, setInviteToken] = useState(() => {
    const match = window.location.pathname.match(/^\/join\/([A-Za-z0-9_-]+)\/?$/);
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
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [groupName, setGroupName] = useState("");
  const [error, setError] = useState("");
  const activeGroup = groups.find((group) => group._id === activeGroupId);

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
    if (!localStorage.getItem("token")) {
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
  };

  if (checkingSession) {
    return <main className="shell"><p className="muted">Checking your session…</p></main>;
  }

  if (!user) {
    return (
      <main className="auth-shell">
        <section className="card auth-card">
          <p className="eyebrow">SPLITWISE</p>
          <h1>Share expenses, simply.</h1>
          <p className="muted">Sign in to manage your groups and settle up.</p>
          {inviteToken && (
            <p className={inviteError ? "error" : "invite-note"} role={inviteError ? "alert" : "status"}>
              {inviteError ||
                (inviteDetails
                  ? `You are invited to join ${inviteDetails.group.name}. Sign in or register to join.`
                  : "Checking your group invitation…")}
            </p>
          )}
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
            <label>
              Password
              <input
                type="password"
                minLength={6}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </label>
            {error && <p className="error" role="alert">{error}</p>}
            <button type="submit">{isRegistering ? "Create account" : "Sign in"}</button>
          </form>
          <button
            className="text-button"
            type="button"
            onClick={() => {
              setIsRegistering((value) => !value);
              setError("");
            }}
          >
            {isRegistering ? "Already have an account? Sign in" : "New here? Create an account"}
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">SPLITWISE</p>
          <h1>Good to see you, {user.name}</h1>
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
