# Splitwise Clone – MERN + Socket.IO backend

```
splitwise/
├── backend/        Express + MongoDB (Mongoose) + Socket.IO
└── frontend-src/   React + Vite frontend
```

## 1. Run the backend

```bash
cd backend
npm install
cp .env.example .env      # then fill in MONGO_URI and JWT_SECRET
npm run dev               # http://localhost:5001
```

Get `MONGO_URI` from MongoDB Atlas (Database > Connect > Drivers). Allow your IP in Atlas Network Access.
Email invitations and settlement notifications require SMTP settings in `backend/.env`. Settlement emails go to the person receiving the payment. For Gmail, use `smtp.gmail.com` and port `465`, set `SMTP_USER` to the sender's Gmail address, and use a Google App Password (not the Gmail account password) for `SMTP_PASSWORD`. Set `SMTP_FROM` to a sender address permitted by that account, then restart the backend.

## 2. Run the frontend

```bash
cd frontend-src
npm install
npm run dev               # http://localhost:5173
```

Start the backend separately. The frontend uses `http://localhost:5001` by default; set `VITE_API_URL` in `frontend-src/.env` to override it.

## 3. Use the components in an existing React app

```bash
npm install axios socket.io-client
```

Copy `frontend-src/api.js` and `frontend-src/socket.js` into your React `src/`.
Create `.env` in the React project (Vite):

```
VITE_API_URL=http://localhost:5001
```

(If you use Create React App, replace `import.meta.env?.VITE_API_URL` with `process.env.REACT_APP_API_URL`.)

`GroupPage.jsx` and `InvitationsBell.jsx` are working examples of the Invite button, add-expense form, live updates and accept/decline. Port the logic into your existing components.

## 4. How the flow works

1. Users register / log in (JWT stored in `localStorage`).
2. User A creates a group once (`POST /api/groups`).
3. A invites B by email (`POST /api/groups/:id/invite`) -> both registered and unregistered recipients receive an email; registered users also get an in-app invitation, and unregistered users see one after signing up with that address.
4. B accepts (`POST /api/invitations/:id/accept`) -> B is added to the same group.
5. Anyone adds an expense -> saved in MongoDB -> `expense:added` is emitted to that group's socket room -> everyone's balances update instantly.
6. Different groups are separate rooms/documents; non-members get 403.

## API

| Method | Route | Purpose |
|---|---|---|
| POST | /api/auth/register | Register |
| POST | /api/auth/login | Login |
| GET | /api/auth/me | Current user |
| POST | /api/groups | Create group |
| GET | /api/groups | My groups |
| GET | /api/groups/:groupId | Group details |
| POST | /api/groups/:groupId/invite | Invite by email |
| POST | /api/groups/:groupId/invite-links | Create a reusable 7-day group invite link |
| GET | /api/invite-links/:token | Preview a group invite link |
| POST | /api/invite-links/:token/accept | Join a group using an invite link |
| DELETE | /api/groups/:groupId/invite-links/:linkId | Revoke an invite link |
| GET | /api/invitations | My pending invitations |
| POST | /api/invitations/:id/accept | Accept |
| POST | /api/invitations/:id/decline | Decline |
| POST | /api/groups/:groupId/expenses | Add expense |
| GET | /api/groups/:groupId/expenses | List expenses |
| PUT | /api/groups/:groupId/expenses/:expenseId | Edit expense (payer or group admin) |
| DELETE | /api/groups/:groupId/expenses/:expenseId | Delete expense |
| GET | /api/groups/:groupId/balances | Net balances + who owes whom |
| POST | /api/groups/:groupId/settlements | Record a settlement |

Expense creation accepts `paidBy` and `splitAmong` member IDs. The selected members split the amount equally; if `splitAmong` is omitted, all group members are included.

## Socket events (server -> client)

`expense:added`, `expense:updated`, `expense:deleted`, `settlement:added`, `group:memberJoined`, `invitation:new`.
Client emits `joinGroup(groupId)` after connecting (token sent in `auth.token`).

## Notes

- Email invitations are delivered through SMTP. Unregistered recipients' invitations are retained for 7 days; after signing up with the invited address, they can accept from the Invitations panel.
- The recipient of a recorded settlement receives an email notification. If email delivery fails, the settlement remains recorded and the API response reports the email failure.
- When a settlement leaves no outstanding group balances, the app clears that group's expenses and settlement records so the group starts fresh.
- Group members can also create a reusable invite link. Anyone with the link can register or sign in and join; links expire after 7 days, and creating a replacement revokes earlier links.
- Expenses let you choose the payer and select which members split the cost equally.
- Money is calculated in paise internally to avoid floating-point errors.
- Before deploying: set a strong `JWT_SECRET`, restrict `CLIENT_URL`, add rate limiting.
