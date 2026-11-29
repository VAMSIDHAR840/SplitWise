// Computes net balance per member and a minimal list of "who pays whom".
// Amounts are handled in paise (integers) to avoid floating point errors.

const toPaise = (n) => Math.round(n * 100);
const fromPaise = (n) => n / 100;

function calculateBalances(memberIds, expenses, settlements) {
  const net = {};
  memberIds.forEach((id) => (net[id.toString()] = 0));

  for (const e of expenses) {
    const total = toPaise(e.amount);
    const participants = e.splitAmong.map((id) => id.toString());
    if (participants.length === 0) continue;

    const share = Math.floor(total / participants.length);
    let remainder = total - share * participants.length;

    // payer is credited the full amount
    const payer = e.paidBy.toString();
    net[payer] = (net[payer] || 0) + total;

    // each participant owes their share (first few absorb leftover paise)
    participants.forEach((p) => {
      const owed = share + (remainder > 0 ? 1 : 0);
      if (remainder > 0) remainder--;
      net[p] = (net[p] || 0) - owed;
    });
  }

  for (const s of settlements) {
    const amt = toPaise(s.amount);
    net[s.paidBy.toString()] = (net[s.paidBy.toString()] || 0) + amt;
    net[s.paidTo.toString()] = (net[s.paidTo.toString()] || 0) - amt;
  }

  // Simplify debts: match biggest debtor with biggest creditor
  const creditors = [];
  const debtors = [];
  Object.entries(net).forEach(([id, amt]) => {
    if (amt > 0) creditors.push({ id, amt });
    else if (amt < 0) debtors.push({ id, amt: -amt });
  });
  creditors.sort((a, b) => b.amt - a.amt);
  debtors.sort((a, b) => b.amt - a.amt);

  const transfers = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].amt, creditors[j].amt);
    transfers.push({ from: debtors[i].id, to: creditors[j].id, amount: fromPaise(pay) });
    debtors[i].amt -= pay;
    creditors[j].amt -= pay;
    if (debtors[i].amt === 0) i++;
    if (creditors[j].amt === 0) j++;
  }

  const netBalances = Object.fromEntries(
    Object.entries(net).map(([id, amt]) => [id, fromPaise(amt)])
  );

  return { netBalances, transfers };
}

module.exports = { calculateBalances };
