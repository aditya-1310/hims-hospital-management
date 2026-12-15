import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth, useCan, type Permission } from './auth';
import { ErrorBoundary, Loading, ToastProvider } from './ui';
import { Layout } from './Layout';
import { LoginPage } from './pages/Login';
import { DashboardPage } from './pages/Dashboard';
import { PatientFormPage, PatientsPage } from './pages/Patients';
import { PatientProfilePage } from './pages/PatientProfile';
import { AppointmentsPage, BookAppointmentPage } from './pages/Appointments';
import { ConsultationPage } from './pages/Consultation';
import { AdmissionsPage, AdmitPage } from './pages/Admissions';
import { AdmissionDetailPage } from './pages/AdmissionDetail';
import { BedsPage } from './pages/Beds';
import { BillDetailPage, BillsPage } from './pages/Bills';
import { AuditPage, DoctorsPage, RatesPage, UsersPage } from './pages/Admin';
import './styles.css';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });

function Protected({ children, need }: { children: React.ReactNode; need?: Permission }) {
  const { user, loading } = useAuth();
  const can = useCan();
  const location = useLocation();
  if (loading) return <div className="main"><Loading /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (need && !can(need)) return <Layout><p className="error-box" role="alert">Your role does not have access to this page.</p></Layout>;
  return <Layout>{children}</Layout>;
}

function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<Protected><DashboardPage /></Protected>} />
      <Route path="/patients" element={<Protected><PatientsPage /></Protected>} />
      <Route path="/patients/new" element={<Protected need="registerPatient"><PatientFormPage /></Protected>} />
      <Route path="/patients/:id" element={<Protected><PatientProfilePage /></Protected>} />
      <Route path="/patients/:id/edit" element={<Protected need="registerPatient"><PatientFormPage /></Protected>} />
      <Route path="/appointments" element={<Protected><AppointmentsPage /></Protected>} />
      <Route path="/appointments/new" element={<Protected need="bookAppointment"><BookAppointmentPage /></Protected>} />
      <Route path="/appointments/:id" element={<Protected><ConsultationPage /></Protected>} />
      <Route path="/admissions" element={<Protected><AdmissionsPage /></Protected>} />
      <Route path="/admissions/new" element={<Protected need="admit"><AdmitPage /></Protected>} />
      <Route path="/admissions/:id" element={<Protected><AdmissionDetailPage /></Protected>} />
      <Route path="/beds" element={<Protected><BedsPage /></Protected>} />
      <Route path="/bills" element={<Protected><BillsPage /></Protected>} />
      <Route path="/bills/:id" element={<Protected><BillDetailPage /></Protected>} />
      <Route path="/admin/users" element={<Protected need="admin"><UsersPage /></Protected>} />
      <Route path="/admin/doctors" element={<Protected need="admin"><DoctorsPage /></Protected>} />
      <Route path="/admin/rates" element={<Protected need="admin"><RatesPage /></Protected>} />
      <Route path="/admin/audit" element={<Protected need="admin"><AuditPage /></Protected>} />
      <Route path="*" element={<Protected><p className="empty">That page does not exist.</p></Protected>} />
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ToastProvider>
          <AuthProvider>
            <ErrorBoundary>
              <App />
            </ErrorBoundary>
          </AuthProvider>
        </ToastProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
