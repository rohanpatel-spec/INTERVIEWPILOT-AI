import axios from "axios";
import { io } from "socket.io-client";

const configured = import.meta.env.VITE_API_URL?.trim();
const production = "https://interviewpilot-ai-aj6k.onrender.com";
const endpoint = new URL(
  configured || (import.meta.env.PROD ? production : "http://localhost:5000"),
);
const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(
  endpoint.hostname,
);
if (
  endpoint.username ||
  endpoint.password ||
  endpoint.pathname !== "/" ||
  endpoint.search ||
  endpoint.hash ||
  (endpoint.protocol !== "https:" &&
    !(loopback && endpoint.protocol === "http:"))
) {
  throw new Error(
    "VITE_API_URL must be an API origin without credentials or a path.",
  );
}

// Ignore a stale development setting in a deployed build.
export const apiOrigin =
  import.meta.env.PROD && loopback ? production : endpoint.origin;
export const api = axios.create({
  baseURL: apiOrigin,
  timeout: import.meta.env.PROD ? 65000 : 15000,
});
api.interceptors.request.use((request) => {
  if (sessionStorage.token)
    request.headers.Authorization = "Bearer " + sessionStorage.token;
  return request;
});

export function connectLive() {
  return io(apiOrigin, {
    auth: { token: sessionStorage.token },
    transports: ["websocket", "polling"],
    tryAllTransports: true,
    reconnectionAttempts: 6,
  });
}
