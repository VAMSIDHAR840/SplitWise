require("dotenv").config();
const http = require("http");
const express = require("express");
const cors = require("cors");

const connectDB = require("./config/db");
const { initSocket } = require("./socket/socket");

const app = express();
const server = http.createServer(app);

app.use(cors({ origin: process.env.CLIENT_URL || "http://localhost:5173", credentials: true }));
app.use(express.json());

app.get("/api/health", (req, res) => res.json({ status: "ok" }));
app.use("/api/auth", require("./routes/authRoutes"));
app.use("/api/groups", require("./routes/groupRoutes"));
app.use("/api/invitations", require("./routes/invitationRoutes"));
app.use("/api/invite-links", require("./routes/groupInviteLinkRoutes"));

app.use((req, res) => res.status(404).json({ message: "Route not found" }));

initSocket(server);
console.log("Initializing server...");
const PORT = process.env.PORT || 5001;
connectDB().then(() => {
  server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
}).catch((err) => {
  console.error("Failed to connect to the database:", err);
  process.exit(1);
});


require("dotenv").config();

console.log("Resend key loaded:",
  !!process.env.RESEND_API_KEY
);
console.log("Resend key format:",
  process.env.RESEND_API_KEY?.startsWith("re_")
);