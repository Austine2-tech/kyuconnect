import { AuthProvider } from './context/AuthContext';
import { AuthPortal } from './portal.jsx';
import InstallAppBanner from './components/InstallAppBanner.jsx';
export default function App() {
  return (
    <AuthProvider>
      <AuthPortal />
      <InstallAppBanner />
    </AuthProvider>
  );
}
