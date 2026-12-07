import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import Home from "./pages/Home.jsx";
import Detail from "./pages/Detail.jsx";
import Room from "./pages/Room.jsx";
import Admin from "./pages/Admin.jsx";
import Join from "./pages/Join.jsx";
import Login from "./pages/Login.jsx";
import Account from "./pages/Account.jsx";
import Users from "./pages/Users.jsx";
import { AuthProvider, useAuth } from "./auth.jsx";

function useHash() {
  const [hash, setHash] = useState(location.hash || "#/");
  useEffect(() => {
    const on = () => setHash(location.hash || "#/");
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return hash;
}

function Header() {
  const { user, can } = useAuth();
  const staff = can("webinars.create") || can("webinars.manage_own") || can("webinars.manage_all");
  return (
    <header className="top">
      <a className="brand" href="#/">Participate</a>
      <nav>
        {staff && <a href="#/admin">Host console</a>}
        {can("users.manage") && <a href="#/admin/users">Users</a>}
        {user ? <a href="#/account">{user.name}</a> : <a href="#/login">Sign in</a>}
      </nav>
    </header>
  );
}

function App() {
  const hash = useHash();
  const { loading, user, needsSetup } = useAuth();
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  let page;
  if (loading) page = <p className="muted">Loading…</p>;
  else if (parts[0] === "w" && parts[1]) page = <Detail key={parts[1]} id={parts[1]} />;
  else if (parts[0] === "room" && parts[1]) page = <Room key={parts[1]} id={parts[1]} />;
  else if (parts[0] === "join" && parts[1]) page = <Join key={parts[1]} id={parts[1]} token={parts[2]} />;
  else if (parts[0] === "admin" && parts[1] === "users") page = <Users />;
  else if (parts[0] === "admin") page = <Admin />;
  else if (parts[0] === "account") page = <Account />;
  else if (parts[0] === "login") page = user ? <Account /> : <Login />;
  else page = <Home />;

  return (
    <>
      <Header />
      {needsSetup && !loading && !user && parts[0] !== "login" && (
        <p className="banner">This server has no admin yet. <a href="#/login">Finish first-time setup</a></p>
      )}
      <main>{page}</main>
    </>
  );
}

createRoot(document.getElementById("root")).render(
  <AuthProvider>
    <App />
  </AuthProvider>,
);
