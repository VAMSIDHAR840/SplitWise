// Put this in your React project: src/socket.js
import { io } from "socket.io-client";

const API_URL = import.meta.env?.VITE_API_URL || "http://localhost:5001";

let socket = null;

export const connectSocket = () => {
  if (socket) return socket;
  socket = io(API_URL, { auth: { token: localStorage.getItem("token") } });
  return socket;
};

export const disconnectSocket = () => {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
};

export const joinGroupRoom = (groupId) =>
  new Promise((resolve) => {
    connectSocket().emit("joinGroup", groupId, (res) => resolve(res));
  });

export const getSocket = () => socket;
