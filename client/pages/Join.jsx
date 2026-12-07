import { useEffect } from "react";
import { storage } from "../api.js";

/** Handles the personal link from emails: #/join/<webinarId>/<token> */
export default function Join({ id, token }) {
  useEffect(() => {
    if (token) storage.set(`attendee:${id}`, token);
    location.replace(`#/room/${id}`);
  }, [id, token]);
  return <p className="muted">Taking you to the webinar…</p>;
}
