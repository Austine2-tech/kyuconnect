import { AuthProvider } from './context/AuthContext';
import { AuthPortal } from './portal.jsx';
export default function App() { return <AuthProvider><AuthPortal /></AuthProvider>; }
