import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";

// Loaded on demand from a pinned version so the main bundle stays small.
const LIVEKIT_ESM = "https://cdn.jsdelivr.net/npm/livekit-client@2.5.7/+esm";

export default function LiveVideo({ id, token: guestToken, canBroadcast: isHost }) {
  const stage = useRef(null);
  const roomRef = useRef(null);
  const [status, setStatus] = useState("connecting");
  const [error, setError] = useState("");
  const [needAudio, setNeedAudio] = useState(false);
  const [cam, setCam] = useState(false);
  const [mic, setMic] = useState(false);
  const [screen, setScreen] = useState(false);
  const [remoteVideos, setRemoteVideos] = useState(0);

  useEffect(() => {
    let room;
    let cancelled = false;
    const els = new Map();

    (async () => {
      try {
        const [{ token, url }, LK] = await Promise.all([
          api(`/api/webinars/${id}/livekit-token`, { method: "POST", token: guestToken }),
          import(/* @vite-ignore */ LIVEKIT_ESM),
        ]);
        if (cancelled) return;
        const { Room, RoomEvent, Track } = LK;
        room = new Room({ adaptiveStream: true, dynacast: true });
        roomRef.current = room;

        const attach = (track, pub) => {
          if (isHost || !stage.current || els.has(track.sid)) return;
          const el = track.attach();
          if (track.kind === Track.Kind.Video) el.className = "lk-video";
          els.set(track.sid, el);
          stage.current.appendChild(el);
          if (track.kind === Track.Kind.Video) setRemoteVideos((n) => n + 1);
        };
        const detach = (track) => {
          track.detach().forEach((e) => e.remove());
          if (els.delete(track.sid) && track.kind === "video") setRemoteVideos((n) => Math.max(0, n - 1));
        };
        room.on(RoomEvent.TrackSubscribed, attach);
        room.on(RoomEvent.TrackUnsubscribed, detach);
        room.on(RoomEvent.AudioPlaybackStatusChanged, () => setNeedAudio(!room.canPlaybackAudio));
        room.on(RoomEvent.Disconnected, () => !cancelled && setStatus("disconnected"));
        room.on(RoomEvent.Reconnecting, () => setStatus("connecting"));
        room.on(RoomEvent.Reconnected, () => setStatus("connected"));

        await room.connect(url, token);
        if (cancelled) return room.disconnect();
        setStatus("connected");
        setNeedAudio(!room.canPlaybackAudio);
        room.remoteParticipants.forEach((p) => p.trackPublications.forEach((pub) => pub.track && attach(pub.track, pub)));
      } catch (e) {
        if (!cancelled) setError(e.message || "Could not connect to the video service");
      }
    })();

    return () => {
      cancelled = true;
      room?.disconnect();
      roomRef.current = null;
    };
  }, [id]);

  const toggle = (fn, set, on) => async () => {
    try {
      await fn(!on);
      set(!on);
    } catch (e) {
      setError(e.message || "Could not access your camera, microphone or screen");
    }
  };
  const lp = () => roomRef.current?.localParticipant;

  // Host preview: show the local camera / screen so the host sees what is being sent.
  useEffect(() => {
    if (!isHost || !stage.current) return;
    const room = roomRef.current;
    if (!room) return;
    const el = stage.current;
    el.querySelectorAll("video").forEach((v) => v.remove());
    for (const pub of room.localParticipant.videoTrackPublications.values()) {
      if (pub.track) {
        const v = pub.track.attach();
        v.className = "lk-video";
        v.muted = true;
        el.appendChild(v);
      }
    }
  }, [cam, screen, isHost]);

  return (
    <div className="lk">
      <div className="lk-stage" ref={stage}>
        {status !== "connected" && !error && <p className="lk-msg">{status === "connecting" ? "Connecting to the stream…" : "Disconnected. Reload to rejoin."}</p>}
        {error && <p className="lk-msg error">{error}</p>}
        {!isHost && status === "connected" && remoteVideos === 0 && <p className="lk-msg">Waiting for the host to start broadcasting…</p>}
      </div>
      {needAudio && !isHost && <button className="btn small lk-audio" onClick={() => roomRef.current?.startAudio().then(() => setNeedAudio(false))}>Click to enable sound</button>}
      {isHost && status === "connected" && (
        <div className="lk-controls">
          <button className={`btn small ${cam ? "" : "ghost"}`} onClick={toggle((v) => lp().setCameraEnabled(v), setCam, cam)}>{cam ? "Stop camera" : "Start camera"}</button>
          <button className={`btn small ${mic ? "" : "ghost"}`} onClick={toggle((v) => lp().setMicrophoneEnabled(v), setMic, mic)}>{mic ? "Mute mic" : "Unmute mic"}</button>
          <button className={`btn small ${screen ? "" : "ghost"}`} onClick={toggle((v) => lp().setScreenShareEnabled(v), setScreen, screen)}>{screen ? "Stop sharing" : "Share screen"}</button>
        </div>
      )}
    </div>
  );
}
