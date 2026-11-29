// Example: src/InvitationsBell.jsx
// Shows pending invitations (live) and lets the user accept/decline.
import React, { useEffect, useState } from "react";
import { getInvitations, acceptInvitation, declineInvitation } from "./api";
import { connectSocket } from "./socket";

export default function InvitationsBell({ onAccepted }) {
  const [invites, setInvites] = useState([]);
  const [isOpen, setIsOpen] = useState(false);

  const load = () => getInvitations().then(setInvites);

  useEffect(() => {
    load();
    const socket = connectSocket();
    socket.on("invitation:new", load); // new invite arrives in real time
    return () => socket.off("invitation:new", load);
  }, []);

  const accept = async (id) => {
    const group = await acceptInvitation(id);
    await load();
    setIsOpen(false);
    onAccepted && onAccepted(group); // e.g. navigate to the group
  };

  const decline = async (id) => {
    await declineInvitation(id);
    load();
  };

  return (
    <div className="invitations-menu">
      <button
        className="invitations-toggle"
        type="button"
        aria-expanded={isOpen}
        aria-controls="pending-invitations"
        onClick={() => setIsOpen((open) => !open)}
      >
        Invitations <span className="invitation-count">{invites.length}</span>
      </button>
      {isOpen && (
        <div className="invitations-panel" id="pending-invitations">
          {invites.length ? (
            <>
              <h4>Pending invitations</h4>
              <ul>
                {invites.map((i) => (
                  <li key={i._id}>
                    <span>
                      {i.invitedBy.name} invited you to <b>{i.groupId.name}</b>
                    </span>
                    <div className="invitation-actions">
                      <button type="button" onClick={() => accept(i._id)}>Accept</button>
                      <button className="secondary-button" type="button" onClick={() => decline(i._id)}>
                        Decline
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="muted">No pending invitations.</p>
          )}
        </div>
      )}
    </div>
  );
}
