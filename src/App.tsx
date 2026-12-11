import React from 'react';
import { GameController } from './components/GameController.tsx';
import { GameDisplay } from './components/GameDisplay.tsx';

export const App: React.FC = () => {
  const isController = window.location.pathname.startsWith('/controller');
  return isController ? <GameController /> : <GameDisplay />;
};
