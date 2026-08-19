// Entry script for the marketing/landing page (index.html) — just wires up
// the light/dark mode toggle. Auth pages and the dashboard have their own
// dedicated entry scripts (signup.js, login.js, dashboard.js).
import './style.css';
import { initThemeToggle } from './lib/theme.js';

initThemeToggle();
