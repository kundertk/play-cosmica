import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AdminPage } from '@/features/admin/AdminPage';
import { AuthProvider, RequireAuth } from '@/features/auth/AuthContext';
import { AccountPage, Home, LoginPage, RegisterPage } from '@/features/auth/AuthPages';
import { Layout } from '@/features/auth/Layout';
import { BattlePage } from '@/features/battles/BattlePage';
import { ComparePage } from '@/features/battles/ComparePage';
import { DemoList } from '@/features/battles/DemoList';
import { GameList, GamePage } from '@/features/games/GamePages';

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<Home />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route element={<RequireAuth />}>
              <Route path="/account" element={<AccountPage />} />
              <Route path="/games" element={<GameList />} />
              <Route path="/games/:id" element={<GamePage />} />
              <Route path="/admin" element={<AdminPage />} />
            </Route>
            <Route path="/demos" element={<DemoList />} />
          </Route>
          {/* the battle viewer takes the whole screen */}
          <Route path="/battle/:id" element={<BattlePage />} />
          {/* development tool: the recording next to a re-simulation in the browser */}
          <Route path="/dev/compare/:id" element={<ComparePage />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
