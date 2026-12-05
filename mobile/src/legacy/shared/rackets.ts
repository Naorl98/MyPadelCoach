// Used-racket listings: the five required photo angles and a small brand / model catalog.
// The catalog only helps typing. A seller whose model is not listed chooses "other" and writes it;
// the server accepts any brand and model text.

export const ANGLES = ['front', 'back', 'right', 'left', 'top'] as const;
export type Angle = (typeof ANGLES)[number];

export const SHAPES = ['round', 'teardrop', 'diamond', 'unknown'] as const;
export const CONDITIONS = ['new', 'like_new', 'good', 'fair', 'worn'] as const;

/** Model lines, without year or edition: the seller adds those in the model field or the description. */
export const CATALOG: Record<string, string[]> = {
  Adidas: ['Metalbone', 'Metalbone CTRL', 'Adipower', 'Adipower Light', 'Cross It', 'Match'],
  Babolat: ['Technical Viper', 'Air Viper', 'Counter Viper', 'Technical Veron', 'Air Veron', 'Counter Veron'],
  Bullpadel: ['Vertex', 'Hack', 'Neuron', 'Elite', 'Flow', 'Indiga', 'Ionic'],
  'Drop Shot': ['Explorer', 'Conqueror', 'Canyon'],
  Dunlop: ['Galactica', 'Aero-Star', 'Blitz'],
  Head: ['Speed', 'Extreme', 'Delta', 'Gravity', 'Radical', 'Zephyr', 'Evo', 'Flash'],
  Kuikma: ['Hybrid', 'Power', 'Control', 'Comfort'],
  Nox: ['AT10 Genius', 'AT10 Luxury', 'ML10 Pro Cup', 'Tempo', 'Equation', 'X-One'],
  Oxdog: ['Ultimate', 'Hyper', 'Sense'],
  'Royal Padel': ['Whip', 'M27', 'Super Aniversario'],
  Siux: ['Diablo', 'Electra', 'Pegasus', 'Fenix', 'Trilogy'],
  StarVie: ['Raptor', 'Triton', 'Metheora', 'Basalto', 'Aquila'],
  Varlion: ['LW', 'Bourne', 'Maxima'],
  Wilson: ['Bela', 'Blade', 'Ultra', 'Carbon Force'],
};
