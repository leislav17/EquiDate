import { createContext } from 'react';

/** Present only in the split view, so standalone lists retain their original share links. */
export const TransmissionShareContext = createContext<{dayId:string;arenaId?:string}|null>(null);
