import { NavLink } from "react-router";

export function TestNavigation() {
  return (
    <nav className="test-navigation" aria-label="Навігація NORA">
      <NavLink to="/test/overview" end>
        Огляд
      </NavLink>
      <NavLink to="/test/courses">Мої курси</NavLink>
      <NavLink to="/test/deadlines" end>
        Дедлайни
      </NavLink>
    </nav>
  );
}
