// The three AI players you sit with. Seats run anticlockwise from you: right, across, left.
export type Voice = 'you' | 'hock' | 'lan' | 'tan';
export interface Kaki { name: string; voice: Voice }
const KAKI: Kaki[] = [
  { name: 'You', voice: 'you' },
  { name: 'Uncle Hock', voice: 'hock' },
  { name: 'Auntie Lan', voice: 'lan' },
  { name: 'Ah Tan', voice: 'tan' },
];
export const kakiAt = (seat: number, humanSeat: number): Kaki => KAKI[(seat - humanSeat + 4) % 4];
export const kakiNames = (humanSeat: number): string[] => [0, 1, 2, 3].map(s => kakiAt(s, humanSeat).name);
