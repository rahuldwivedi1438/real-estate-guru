// Routes for both portals. Company routes are gated by module permission; Super Admin routes by platform role.
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useAuth } from './lib/auth';
import { CompanyShell, PlatformShell } from './layouts/Shell';
import { Empty, Loading } from './components/ui';
import Login from './pages/auth/Login';
import NotificationsPage from './pages/NotificationsPage';
import SaDashboard from './pages/sa/Dashboard';
import SaCustomers from './pages/sa/Customers';
import SaCustomerDetail from './pages/sa/CustomerDetail';
import SaPlans from './pages/sa/Plans';
import SaPayments from './pages/sa/Payments';
import SaTickets from './pages/sa/Tickets';
import SaUsers from './pages/sa/Users';
import SaSettings from './pages/sa/Settings';
import SaProfile from './pages/sa/Profile';
import Dashboard from './pages/company/Dashboard';
import Projects from './pages/company/Projects';
import ProjectDetail from './pages/company/ProjectDetail';
import Leads from './pages/company/Leads';
import LeadDetail from './pages/company/LeadDetail';
import Clients from './pages/company/Clients';
import ClientDetail from './pages/company/ClientDetail';
import Employees from './pages/company/Employees';
import EmployeeDetail from './pages/company/EmployeeDetail';
import Attendance from './pages/company/Attendance';
import Leave from './pages/company/Leave';
import Expenses from './pages/company/Expenses';
import Requests from './pages/company/Requests';
import Support from './pages/company/Support';
import Settings from './pages/company/Settings';
import Subscription from './pages/company/Subscription';
import Checkout from './pages/company/Checkout';
import Profile from './pages/company/Profile';

function RequireUser({ type, children }: { type: 'platform' | 'company'; children: ReactNode }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to={`${type === 'platform' ? '/sa/login' : '/login'}?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (user.type !== type) return <Navigate to={user.type === 'platform' ? '/sa/dashboard' : '/dashboard'} replace />;
  if (user.type === 'company' && user.renewOnly && !['/subscription', '/profile', '/notifications'].some((p) => loc.pathname.startsWith(p))) return <Navigate to="/subscription" replace />;
  return <>{children}</>;
}

/** Hide a page when the role lacks the module permission. */
function Gate({ module, action = 'view', children }: { module: string; action?: string; children: ReactNode }) {
  const { can } = useAuth();
  if (!can(module, action)) return <main className="page"><Empty icon="lock" title="You don't have access to this page">Ask your Admin to grant access to this module.</Empty></main>;
  return <>{children}</>;
}

function Home() {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={user.type === 'platform' ? '/sa/dashboard' : '/dashboard'} replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/login" element={<Login portal="company" />} />
      <Route path="/sa/login" element={<Login portal="platform" />} />

      <Route path="/sa" element={<RequireUser type="platform"><PlatformShell /></RequireUser>}>
        <Route index element={<Navigate to="/sa/dashboard" replace />} />
        <Route path="dashboard" element={<Gate module="dashboard"><SaDashboard /></Gate>} />
        <Route path="customers" element={<Gate module="customers"><SaCustomers /></Gate>} />
        <Route path="customers/:id" element={<Gate module="customers"><SaCustomerDetail /></Gate>} />
        <Route path="plans" element={<Gate module="plans"><SaPlans /></Gate>} />
        <Route path="payments" element={<Gate module="payments"><SaPayments /></Gate>} />
        <Route path="tickets" element={<Gate module="tickets"><SaTickets /></Gate>} />
        <Route path="users" element={<Gate module="users"><SaUsers /></Gate>} />
        <Route path="settings" element={<Gate module="settings"><SaSettings /></Gate>} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="profile" element={<SaProfile />} />
      </Route>

      <Route element={<RequireUser type="company"><CompanyShell /></RequireUser>}>
        <Route path="/dashboard" element={<Gate module="dashboard"><Dashboard /></Gate>} />
        <Route path="/projects" element={<Gate module="projects"><Projects /></Gate>} />
        <Route path="/projects/:id" element={<Gate module="projects"><ProjectDetail /></Gate>} />
        <Route path="/leads" element={<Gate module="leads"><Leads /></Gate>} />
        <Route path="/leads/:id" element={<Gate module="leads"><LeadDetail /></Gate>} />
        <Route path="/clients" element={<Gate module="clients"><Clients /></Gate>} />
        <Route path="/clients/:id" element={<Gate module="clients"><ClientDetail /></Gate>} />
        <Route path="/employees" element={<Gate module="employees"><Employees /></Gate>} />
        <Route path="/employees/:id" element={<Gate module="employees"><EmployeeDetail /></Gate>} />
        <Route path="/attendance" element={<Gate module="attendance"><Attendance /></Gate>} />
        <Route path="/leave" element={<Gate module="leave"><Leave /></Gate>} />
        <Route path="/expenses" element={<Gate module="expenses"><Expenses /></Gate>} />
        <Route path="/requests" element={<Gate module="requests"><Requests /></Gate>} />
        <Route path="/support" element={<Gate module="tickets"><Support /></Gate>} />
        <Route path="/settings/*" element={<Gate module="settings"><Settings /></Gate>} />
        <Route path="/subscription" element={<Gate module="subscription"><Subscription /></Gate>} />
        <Route path="/subscription/checkout" element={<Gate module="subscription"><Checkout /></Gate>} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/profile" element={<Profile />} />
      </Route>
      <Route path="*" element={<main className="page"><Empty icon="alert" title="Page not found">Check the address or go back to the dashboard.</Empty></main>} />
    </Routes>
  );
}
