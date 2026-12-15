import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuth, useCan } from './auth';
import { titleCase } from './format';

export function Layout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const can = useCan();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);

  return (
    <div className="shell">
      <aside className={`sidebar${open ? ' open' : ''}`}>
        <div className="sidebar-top">
          <div className="brand"><span className="brand-mark" aria-hidden>✚</span>HIMS</div>
          <button className="btn btn-sm menu-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>Menu</button>
        </div>
        <nav className="nav" aria-label="Main">
          <NavLink to="/" end>Dashboard</NavLink>
          <NavLink to="/patients">Patients</NavLink>
          <NavLink to="/appointments">Appointments</NavLink>
          <NavLink to="/admissions">Inpatients</NavLink>
          <NavLink to="/beds">Beds</NavLink>
          {can('bill') && <NavLink to="/bills">Bills</NavLink>}
          {can('admin') && (
            <>
              <span className="nav-group">Administration</span>
              <NavLink to="/admin/users">Users</NavLink>
              <NavLink to="/admin/doctors">Doctors</NavLink>
              <NavLink to="/admin/rates">Charge rates</NavLink>
              <NavLink to="/admin/audit">Audit log</NavLink>
            </>
          )}
        </nav>
        <div className="who">
          <strong>{user?.name}</strong>
          <span className="role">{user && titleCase(user.role)}</span>
          <button className="btn btn-sm" onClick={() => void logout()}>Log out</button>
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
