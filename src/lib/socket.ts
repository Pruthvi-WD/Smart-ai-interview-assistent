import { io } from "socket.io-client";
import { auth } from "@/lib/firebase";

const socket = io(window.location.origin, {
  autoConnect: false,
  transports: ["polling", "websocket"],
});

export async function connectSocket(): Promise<boolean> {
  try {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      return false;
    }
    const token = await currentUser.getIdToken();
    socket.auth = { token };
    if (!socket.connected) {
      socket.connect();
    }
    return true;
  } catch (err) {
    console.warn("Live feedback socket connection unavailable:", err);
    return false;
  }
}

export default socket;
