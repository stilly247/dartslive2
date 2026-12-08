import { Link, NavLink, Outlet } from "react-router-dom";

export function Layout() {
  return (
    <div className="shell">
      <div className="grain" aria-hidden />
      <header className="topbar">
        <Link to="/" className="brand">
          <span className="brand-mark" aria-hidden>
            <span />
          </span>
          <span className="brand-word">
            Darts<em>Live</em>
          </span>
        </Link>
        <nav>
          <NavLink to="/" end>
            Matches
          </NavLink>
          <NavLink to="/new" className="nav-cta">
            New match
          </NavLink>
        </nav>
      </header>
      <main>
        <Outlet />
      </main>
      <footer className="footer">
        <span>Darts Live</span>
        <span>Game on.</span>
      </footer>
    </div>
  );
}
