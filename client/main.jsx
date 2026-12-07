import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import Home from "./pages/Home.jsx";
import Detail from "./pages/Detail.jsx";
import Room from "./pages/Room.jsx";
import Admin from "./pages/Admin.jsx";
import Join from "./pages/Join.jsx";

function useHash() {
  const [hash, setHash] = useState(location.hash || "#/");
  useEffect(() => {
    const on = () => setHash(location.hash || "#/");
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return hash;
}

function App() {
  const hash = useHash();
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  let page;
  if (parts[0] === "w" && parts[1]) page = <Detail key={parts[1]} id={parts[1]} />;
  else if (parts[0] === "room" && parts[1]) page = <Room key={parts[1]} id={parts[1]} />;
  else if (parts[0] === "join" && parts[1]) page = <Join key={parts[1]} id={parts[1]} token={parts[2]} />;
  else if (parts[0] === "admin") page = <Admin />;
  else page = <Home />;

  return (
    <>
      <header className="top">
        <a className="brand" href="#/">Webinars</a>
        <a className="host-link" href="#/admin">Host console</a>
      </header>
      <main>{page}</main>
    </>
  );
}

createRoot(document.getElementById("root")).render(<App />);
