import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import { AuthGate } from './pages/Auth';
import { BooksPage } from './pages/Books';
import { AddBookPage } from './pages/AddBook';
import { LibrariesPage } from './pages/Libraries';
import { SettingsPage } from './pages/Settings';

type Tab = 'books' | 'add' | 'libraries' | 'settings';

export function App() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>('books');

  const auth = useQuery({
    queryKey: ['auth'],
    queryFn: () => api<{ needsSetup: boolean; authed: boolean }>('/api/auth/status'),
  });

  if (auth.isLoading) return <div className="center-screen">Loading…</div>;
  if (auth.isError) return <div className="center-screen">Can't reach the server.</div>;

  if (auth.data!.needsSetup || !auth.data!.authed) {
    return (
      <AuthGate
        needsSetup={auth.data!.needsSetup}
        onAuthed={() => queryClient.invalidateQueries({ queryKey: ['auth'] })}
      />
    );
  }

  return (
    <div className="app">
      <header className="topbar">
        <h1>📚 Library2Libby</h1>
      </header>
      <main className="content">
        {tab === 'books' && <BooksPage />}
        {tab === 'add' && <AddBookPage onAdded={() => setTab('books')} />}
        {tab === 'libraries' && <LibrariesPage />}
        {tab === 'settings' && <SettingsPage />}
      </main>
      <nav className="tabbar">
        <button className={tab === 'books' ? 'active' : ''} onClick={() => setTab('books')}>
          My Books
        </button>
        <button className={tab === 'add' ? 'active' : ''} onClick={() => setTab('add')}>
          ＋ Add
        </button>
        <button className={tab === 'libraries' ? 'active' : ''} onClick={() => setTab('libraries')}>
          Libraries
        </button>
        <button className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}>
          Settings
        </button>
      </nav>
    </div>
  );
}
