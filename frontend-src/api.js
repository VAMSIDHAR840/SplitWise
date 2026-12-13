// Put this in your React project: src/api.js   (npm install axios socket.io-client)
import axios from "axios";

const API_URL = import.meta.env?.VITE_API_URL || "http://localhost:5001";

const api = axios.create({ baseURL: `${API_URL}/api` });

// Attach JWT to every request
api.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export const register = (data) => api.post("/auth/register", data).then((r) => r.data);
export const login = (data) => api.post("/auth/login", data).then((r) => r.data);
export const requestPasswordReset = (email) =>
  api.post("/auth/forgot-password", { email }).then((r) => r.data);
export const resetPassword = (token, password) =>
  api.post("/auth/reset-password", { token, password }).then((r) => r.data);
export const getCurrentUser = () => api.get("/auth/me").then((r) => r.data);

export const createGroup = (name) => api.post("/groups", { name }).then((r) => r.data);
export const getMyGroups = () => api.get("/groups").then((r) => r.data);
export const getGroup = (id) => api.get(`/groups/${id}`).then((r) => r.data);
export const inviteToGroup = (id, email) =>
  api.post(`/groups/${id}/invite`, { email }).then((r) => r.data);
export const createGroupInviteLink = (id) =>
  api.post(`/groups/${id}/invite-links`).then((r) => r.data);
export const revokeGroupInviteLink = (groupId, linkId) =>
  api.delete(`/groups/${groupId}/invite-links/${linkId}`).then((r) => r.data);
export const getGroupInviteLinkDetails = (token) =>
  api.get(`/invite-links/${encodeURIComponent(token)}`).then((r) => r.data);
export const acceptGroupInviteLink = (token) =>
  api.post(`/invite-links/${encodeURIComponent(token)}/accept`).then((r) => r.data);

export const getInvitations = () => api.get("/invitations").then((r) => r.data);
export const acceptInvitation = (id) => api.post(`/invitations/${id}/accept`).then((r) => r.data);
export const declineInvitation = (id) => api.post(`/invitations/${id}/decline`).then((r) => r.data);

export const addExpense = (groupId, data) =>
  api.post(`/groups/${groupId}/expenses`, data).then((r) => r.data);
export const getExpenses = (groupId) => api.get(`/groups/${groupId}/expenses`).then((r) => r.data);
export const updateExpense = (groupId, expenseId, data) =>
  api.put(`/groups/${groupId}/expenses/${expenseId}`, data).then((r) => r.data);
export const deleteExpense = (groupId, expenseId) =>
  api.delete(`/groups/${groupId}/expenses/${expenseId}`).then((r) => r.data);
export const getBalances = (groupId) => api.get(`/groups/${groupId}/balances`).then((r) => r.data);
export const addSettlement = (groupId, data) =>
  api.post(`/groups/${groupId}/settlements`, data).then((r) => r.data);

export default api;
