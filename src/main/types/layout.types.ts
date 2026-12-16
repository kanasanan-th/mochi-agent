export interface WorkArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LayoutInput {
  x: number;
  y: number;
  flipped: boolean;
  height: number;
  preferred?: number;
  minHeight?: number;
  width: number;
  preferredWidth?: number;
  minWidth?: number;
  maxWidth?: number;
  zone: number;
  area: WorkArea;
  lockFlip?: boolean;
}

export interface LayoutResult {
  x: number;
  y: number;
  width: number;
  height: number;
  flipped: boolean;
}
