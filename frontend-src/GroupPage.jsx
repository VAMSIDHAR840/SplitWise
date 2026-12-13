// Example screen: src/GroupPage.jsx
// Shows one group, lets members invite by email, add expenses, and updates live.
// Adapt the markup/classNames to your existing Splitwise UI.
import React, { useEffect, useState, useCallback } from "react";
import {
  getGroup,
  getExpenses,
  getBalances,
  addExpense,
  updateExpense,
  deleteExpense,
  addSettlement,
  createGroupInviteLink,
  revokeGroupInviteLink,
} from "./api";
import { connectSocket, joinGroupRoom } from "./socket";

export default function GroupPage({
  groupId,
  currentUser,
  settleUpOpen = false,
  onCloseSettleUp,
}) {
  const [group, setGroup] = useState(null);
  const [expenses, setExpenses] = useState([]);
  const [balances, setBalances] = useState({ netBalances: {}, transfers: [] });
  const [desc, setDesc] = useState("");
  const [amount, setAmount] = useState("");
  const [msg, setMsg] = useState("");
  const [paidBy, setPaidBy] = useState(currentUser.id);
  const [splitAmong, setSplitAmong] = useState([]);
  const [editingExpenseId, setEditingExpenseId] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editAmount, setEditAmount] = useState("");
  const [editPaidBy, setEditPaidBy] = useState("");
  const [editSplitAmong, setEditSplitAmong] = useState([]);
  const [editBusy, setEditBusy] = useState(false);
  const [deleteBusyExpenseId, setDeleteBusyExpenseId] = useState("");
  const [inviteLink, setInviteLink] = useState(null);
  const [shareOptionsOpen, setShareOptionsOpen] = useState(false);
  const [linkBusy, setLinkBusy] = useState(false);
  const [settlementTo, setSettlementTo] = useState("");
  const [settlementAmount, setSettlementAmount] = useState("");
  const [settlementBusy, setSettlementBusy] = useState(false);

  const load = useCallback(async () => {
    const [g, e, b] = await Promise.all([
      getGroup(groupId),
      getExpenses(groupId),
      getBalances(groupId),
    ]);
    setGroup(g);
    setExpenses(e);
    setBalances(b);
    setPaidBy(currentUser.id);
    setSplitAmong(g.members.map((member) => member._id));
  }, [groupId, currentUser.id]);

  useEffect(() => {
    load();

    const socket = connectSocket();
    joinGroupRoom(groupId);

    // Live updates from other members
    const onExpense = ({ expense, balances }) => {
      setExpenses((prev) =>
        prev.some((x) => x._id === expense._id) ? prev : [expense, ...prev]
      );
      setBalances(balances);
    };
    const onDeleted = ({ expenseId, balances }) => {
      setExpenses((prev) => prev.filter((x) => x._id !== expenseId));
      setBalances(balances);
    };
    const onUpdated = ({ expense, balances }) => {
      setExpenses((prev) => prev.map((item) => item._id === expense._id ? expense : item));
      setBalances(balances);
    };
    const onSettlement = ({ balances, historyCleared }) => {
      setBalances(balances);
      if (historyCleared) setExpenses([]);
    };
    const onJoined = () => load(); // refresh member list

    socket.on("expense:added", onExpense);
    socket.on("expense:deleted", onDeleted);
    socket.on("expense:updated", onUpdated);
    socket.on("settlement:added", onSettlement);
    socket.on("group:memberJoined", onJoined);

    return () => {
      socket.off("expense:added", onExpense);
      socket.off("expense:deleted", onDeleted);
      socket.off("expense:updated", onUpdated);
      socket.off("settlement:added", onSettlement);
      socket.off("group:memberJoined", onJoined);
      socket.emit("leaveGroup", groupId);
    };
  }, [groupId, load]);

  const nameOf = (id) =>
    group?.members.find((m) => m._id === id)?.name || "Unknown";
  const incomingTransfers = balances.transfers.filter(
    (transfer) => transfer.to === currentUser.id
  );
  const outgoingTransfers = balances.transfers.filter(
    (transfer) => transfer.from === currentUser.id
  );
  const incomingTotal = incomingTransfers.reduce((total, transfer) => total + transfer.amount, 0);
  const outgoingTotal = outgoingTransfers.reduce((total, transfer) => total + transfer.amount, 0);
  const owedTransfers = outgoingTransfers;
  const selectedTransfer =
    owedTransfers.find((transfer) => transfer.to === settlementTo) || owedTransfers[0];

  useEffect(() => {
    if (!settleUpOpen) return;
    const firstTransfer = owedTransfers[0];
    setSettlementTo(firstTransfer?.to || "");
    setSettlementAmount(firstTransfer ? String(firstTransfer.amount) : "");
  }, [settleUpOpen, groupId, balances.transfers]);

  const handleAddExpense = async (e) => {
    e.preventDefault();
    if (splitAmong.length === 0) {
      setMsg("Choose at least one member to split the expense");
      return;
    }

    try {
      const result = await addExpense(groupId, {
        description: desc,
        amount: Number(amount),
        paidBy,
        splitAmong,
      });
      setExpenses((prev) =>
        prev.some((expense) => expense._id === result.expense._id)
          ? prev
          : [result.expense, ...prev]
      );
      setBalances(result.balances);
      setDesc("");
      setAmount("");
      setMsg("Expense added successfully.");
    } catch (err) {
      setMsg(err.response?.data?.message || "Could not add expense");
    }
  };

  const startEditingExpense = (expense) => {
    setEditingExpenseId(expense._id);
    setEditDescription(expense.description);
    setEditAmount(String(expense.amount));
    setEditPaidBy(expense.paidBy?._id || currentUser.id);
    setEditSplitAmong(expense.splitAmong?.map((member) => member._id) || []);
  };

  const handleUpdateExpense = async (e, expenseId) => {
    e.preventDefault();
    if (editSplitAmong.length === 0) {
      setMsg("Choose at least one member to split the expense");
      return;
    }

    setEditBusy(true);
    try {
      const result = await updateExpense(groupId, expenseId, {
        description: editDescription,
        amount: Number(editAmount),
        paidBy: editPaidBy,
        splitAmong: editSplitAmong,
      });
      setExpenses((prev) =>
        prev.map((expense) => expense._id === result.expense._id ? result.expense : expense)
      );
      setBalances(result.balances);
      setEditingExpenseId("");
      setMsg("Expense updated successfully.");
    } catch (err) {
      setMsg(err.response?.data?.message || "Could not update expense");
    } finally {
      setEditBusy(false);
    }
  };

  const handleDeleteExpense = async (expense) => {
    if (!window.confirm(`Delete "${expense.description}"? This cannot be undone.`)) return;

    setDeleteBusyExpenseId(expense._id);
    setMsg("");
    try {
      const result = await deleteExpense(groupId, expense._id);
      setExpenses((prev) => prev.filter((item) => item._id !== expense._id));
      setBalances(result.balances);
      setMsg("Expense deleted");
    } catch (err) {
      setMsg(err.response?.data?.message || "Could not delete expense");
    } finally {
      setDeleteBusyExpenseId("");
    }
  };

  const toggleEditSplitMember = (memberId) => {
    setEditSplitAmong((members) =>
      members.includes(memberId)
        ? members.filter((id) => id !== memberId)
        : [...members, memberId]
    );
  };

  const handleInvite = async () => {
    if (inviteLink) {
      await handleShareInviteLink();
      return;
    }

    setLinkBusy(true);
    setMsg("");
    try {
      const link = await createGroupInviteLink(groupId);
      setInviteLink(link);
      setShareOptionsOpen(true);
      setMsg("Invite link ready. Choose how you want to share it.");
    } catch (err) {
      setMsg(err.response?.data?.message || "Could not prepare invite link");
    } finally {
      setLinkBusy(false);
    }
  };

  const handleSettleUp = async (e) => {
    e.preventDefault();
    if (!selectedTransfer) return;

    setSettlementBusy(true);
    try {
      const result = await addSettlement(groupId, {
        paidTo: selectedTransfer.to,
        amount: Number(settlementAmount),
      });
      setBalances(result.balances);
      if (result.historyCleared) {
        setExpenses([]);
        setMsg("Group settled. Expenses and settlement history cleared.");
      } else {
        setMsg("Settlement recorded.");
      }
      onCloseSettleUp?.();
    } catch (err) {
      setMsg(err.response?.data?.message || "Could not record settlement");
    } finally {
      setSettlementBusy(false);
    }
  };

  const handleCopyInviteLink = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink.inviteUrl);
      setMsg("Invite link copied");
    } catch {
      setMsg("Copy was blocked. Select the link below and copy it manually.");
    }
  };

  const handleShareInviteLink = async () => {
    const shareData = {
      title: `Join ${group.name} on Splitwise`,
      text: `You are invited to join ${group.name} on Splitwise.`,
      url: inviteLink.inviteUrl,
    };

    if (!navigator.share) {
      setShareOptionsOpen(true);
      return;
    }

    try {
      await navigator.share(shareData);
      setMsg("Invite shared");
      setShareOptionsOpen(false);
    } catch (err) {
      if (err.name === "AbortError") return;
      setShareOptionsOpen(true);
      setMsg("Could not open the share sheet. Choose a share option below.");
    }
  };

  const handleRevokeInviteLink = async () => {
    try {
      await revokeGroupInviteLink(groupId, inviteLink.inviteLinkId);
      setInviteLink(null);
      setMsg("Invite link revoked");
    } catch (err) {
      setMsg(err.response?.data?.message || "Could not revoke invite link");
    }
  };

  const toggleSplitMember = (memberId) => {
    setSplitAmong((members) =>
      members.includes(memberId)
        ? members.filter((id) => id !== memberId)
        : [...members, memberId]
    );
  };

  if (!group) return <p>Loading…</p>;

  return (
    <div style={{ maxWidth: "none", margin: "0 auto", padding: 16 }}>
      <h2>{group.name}</h2>

      <section className="personal-balances" aria-label="Your group balance">
        <div className="personal-balance-summary">
          <h3>Your balance</h3>
          {incomingTotal > 0 ? (
            <p>You are owed <strong>+₹{incomingTotal.toFixed(2)}</strong></p>
          ) : outgoingTotal > 0 ? (
            <p>You owe <strong className="balance-negative">−₹{outgoingTotal.toFixed(2)}</strong></p>
          ) : (
            <p>You are all settled up.</p>
          )}
        </div>
        {incomingTransfers.length > 0 && (
          <ul className="personal-balance-list">
            {incomingTransfers.map((transfer) => (
              <li key={`${transfer.from}-${transfer.to}`}>
                <strong>{nameOf(transfer.from)}</strong> owes you ₹{transfer.amount.toFixed(2)}
              </li>
            ))}
          </ul>
        )}
        {outgoingTransfers.length > 0 && (
          <ul className="personal-balance-list">
            {outgoingTransfers.map((transfer) => (
              <li key={`${transfer.from}-${transfer.to}`}>
                You owe <strong>{nameOf(transfer.to)}</strong> ₹{transfer.amount.toFixed(2)}
              </li>
            ))}
          </ul>
        )}
      </section>

      {settleUpOpen && (
        <div
          className="settle-up-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onCloseSettleUp?.();
          }}
        >
          <section
            className="settle-up-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settle-up-title"
          >
            <h3 id="settle-up-title">Settle up</h3>
            <p>Do you want to clear this amount? The group will be notified when you confirm.</p>
            <p className="muted">
              Expense and settlement history is cleared only after all group balances are settled.
            </p>
            {selectedTransfer ? (
              <form className="settle-up-form" onSubmit={handleSettleUp}>
                <label>
                  Pay
                  <select
                    value={selectedTransfer.to}
                    onChange={(event) => {
                      const transfer = owedTransfers.find(
                        (item) => item.to === event.target.value
                      );
                      setSettlementTo(event.target.value);
                      setSettlementAmount(transfer ? String(transfer.amount) : "");
                    }}
                  >
                    {owedTransfers.map((transfer) => (
                      <option key={transfer.to} value={transfer.to}>
                        {nameOf(transfer.to)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Amount (up to ₹{selectedTransfer.amount.toFixed(2)})
                  <input
                    type="number"
                    min="0.01"
                    max={selectedTransfer.amount}
                    step="0.01"
                    value={settlementAmount}
                    onChange={(event) => setSettlementAmount(event.target.value)}
                    required
                  />
                </label>
                <p className="settle-up-confirmation">
                  Confirm paying ₹{Number(settlementAmount || selectedTransfer.amount).toFixed(2)} to{" "}
                  {nameOf(selectedTransfer.to)}?
                </p>
                <div className="settle-up-actions">
                  <button type="submit" disabled={settlementBusy}>
                    {settlementBusy ? "Recording…" : "Yes, confirm payment"}
                  </button>
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={settlementBusy}
                    onClick={() => onCloseSettleUp?.()}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <>
                <p>You don’t owe anyone in this group right now.</p>
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => onCloseSettleUp?.()}
                >
                  Close
                </button>
              </>
            )}
          </section>
        </div>
      )}

      <h4>Members</h4>
      <ul>
        {group.members.map((m) => (
          <li key={m._id}>
            {m.name} {m._id === group.createdBy._id && "(Admin)"}
            {m._id === currentUser.id && " (You)"}
          </li>
        ))}
      </ul>

      <div className="invite-link-controls">
        <button type="button" disabled={linkBusy} onClick={handleInvite}>
          {linkBusy ? "Preparing invite…" : "Invite"}
        </button>
        {inviteLink && (
          <div className="invite-link">
            <p>
              Anyone with this link can join until{" "}
              {new Date(inviteLink.expiresAt).toLocaleString()}.
            </p>
            <a href={inviteLink.inviteUrl}>{inviteLink.inviteUrl}</a>
            <div className="invite-link-actions">
              <button
                type="button"
                aria-expanded={shareOptionsOpen}
                aria-controls="invite-share-options"
                onClick={handleShareInviteLink}
              >
                Share
              </button>
              <button type="button" onClick={handleCopyInviteLink}>Copy link</button>
              <button className="secondary-button" type="button" onClick={handleRevokeInviteLink}>
                Revoke
              </button>
            </div>
            {shareOptionsOpen && (
              <div className="invite-share-options" id="invite-share-options">
                {typeof navigator.share === "function" && (
                  <button type="button" onClick={handleShareInviteLink}>
                    More apps
                  </button>
                )}
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(`You are invited to join ${group.name} on Splitwise: ${inviteLink.inviteUrl}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  WhatsApp
                </a>
                <a
                  href={`https://t.me/share/url?url=${encodeURIComponent(inviteLink.inviteUrl)}&text=${encodeURIComponent(`You are invited to join ${group.name} on Splitwise.`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Telegram
                </a>
                <a
                  href={`mailto:?subject=${encodeURIComponent(`Join ${group.name} on Splitwise`)}&body=${encodeURIComponent(`You are invited to join ${group.name} on Splitwise: ${inviteLink.inviteUrl}`)}`}
                >
                  Email
                </a>
              </div>
            )}
          </div>
        )}
      </div>
      {msg && <p>{msg}</p>}

      <h4 className="add-expense-heading">Add expense</h4>
      <form className="expense-form" onSubmit={handleAddExpense}>
        <label>
          Description
          <input
            placeholder="e.g. Dinner"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            required
          />
        </label>
        <label>
          Amount ₹
          <input
            type="number"
            min="0.01"
            step="0.01"
            placeholder="0.00"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
        </label>
        <label>
          Who paid?
          <select value={paidBy} onChange={(e) => setPaidBy(e.target.value)} required>
            {group.members.map((member) => (
              <option key={member._id} value={member._id}>
                {member.name}{member._id === currentUser.id ? " (You)" : ""}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="split-picker">
          <legend>Split equally among</legend>
          {group.members.map((member) => (
            <label key={member._id}>
              <input
                type="checkbox"
                checked={splitAmong.includes(member._id)}
                onChange={() => toggleSplitMember(member._id)}
              />
              {member.name}{member._id === currentUser.id ? " (You)" : ""}
            </label>
          ))}
          <small>Unselected members will not be charged for this expense.</small>
        </fieldset>
        <button type="submit">Add</button>
      </form>

      <h4 hidden={!expenses.length}>Expenses</h4>
      <ul className="expense-list" hidden={!expenses.length}>
        {expenses.map((x) => {
          const canEdit =
            x.paidBy?._id === currentUser.id || group.createdBy?._id === currentUser.id;
          const isEditing = editingExpenseId === x._id;

          return (
            <li className="expense-card" key={x._id}>
              {isEditing ? (
                <form className="expense-form expense-edit-form" onSubmit={(e) => handleUpdateExpense(e, x._id)}>
                  <label>
                    Description
                    <input
                      value={editDescription}
                      onChange={(e) => setEditDescription(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    Amount ₹
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={editAmount}
                      onChange={(e) => setEditAmount(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    Who paid?
                    <select value={editPaidBy} onChange={(e) => setEditPaidBy(e.target.value)} required>
                      {group.members.map((member) => (
                        <option key={member._id} value={member._id}>
                          {member.name}{member._id === currentUser.id ? " (You)" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <fieldset className="split-picker">
                    <legend>Split equally among</legend>
                    {group.members.map((member) => (
                      <label key={member._id}>
                        <input
                          type="checkbox"
                          checked={editSplitAmong.includes(member._id)}
                          onChange={() => toggleEditSplitMember(member._id)}
                        />
                        {member.name}{member._id === currentUser.id ? " (You)" : ""}
                      </label>
                    ))}
                  </fieldset>
                  <div className="expense-edit-actions">
                    <button type="submit" disabled={editBusy}>
                      {editBusy ? "Saving…" : "Save changes"}
                    </button>
                    <button
                      className="secondary-button"
                      type="button"
                      disabled={editBusy}
                      onClick={() => setEditingExpenseId("")}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <div className="expense-card-details">
                  <div className="expense-card-header">
                    <div>
                      <h5>{x.description}</h5>
                      <p className="expense-card-meta">
                        ₹{Number(x.amount).toFixed(2)} paid by {x.paidBy?.name || "Unknown"}
                      </p>
                    </div>
                    {canEdit && (
                      <div className="expense-card-actions">
                        <button
                          className="expense-edit-button"
                          type="button"
                          aria-label={`Edit ${x.description}`}
                          title="Edit expense"
                          onClick={() => startEditingExpense(x)}
                        >
                          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
                            <path d="M12 20h9" />
                            <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z" />
                          </svg>
                        </button>
                        <button
                          className="expense-delete-button"
                          type="button"
                          aria-label={`Delete ${x.description}`}
                          title="Delete expense"
                          disabled={Boolean(deleteBusyExpenseId)}
                          onClick={() => handleDeleteExpense(x)}
                        >
                          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
                            <path d="M4 7h16" />
                            <path d="M10 11v6m4-6v6" />
                            <path d="m5 7 1 14h12l1-14M9 7V4h6v3" />
                          </svg>
                        </button>
                      </div>
                    )}
                  </div>
                  {x.splitAmong?.length > 0 && (
                    <p className="expense-card-meta">
                      Split among {x.splitAmong.map((member) => member.name).join(", ")}
                    </p>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

    </div>
  );
}
