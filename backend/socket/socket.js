const jwt = require("jsonwebtoken");
const { Server } = require("socket.io");
const Group = require("../models/Group");

let io;

const initSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: { origin: process.env.CLIENT_URL || "http://localhost:5173", credentials: true },
  });

  // Authenticate every socket connection with the same JWT used for the REST API
  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth && socket.handshake.auth.token;
      if (!token) return next(new Error("No token"));
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      socket.userId = decoded.id;
      next();
    } catch (err) {
      next(new Error("Invalid token"));
    }
  });

  io.on("connection", (socket) => {
    // Client asks to join a group "room"; we verify membership first
    socket.on("joinGroup", async (groupId, ack) => {
      try {
        const group = await Group.findById(groupId);
        const ok = group && group.members.some((m) => m.toString() === socket.userId);
        if (!ok) return ack && ack({ ok: false, message: "Not a member" });
        socket.join(groupId);
        ack && ack({ ok: true });
      } catch (e) {
        ack && ack({ ok: false, message: "Could not join" });
      }
    });

    socket.on("leaveGroup", (groupId) => socket.leave(groupId));

    // Personal room so a user receives their own invitations live
    socket.join(`user:${socket.userId}`);
  });

  return io;
};

const getIO = () => {
  if (!io) throw new Error("Socket.io not initialised");
  return io;
};

module.exports = { initSocket, getIO };
