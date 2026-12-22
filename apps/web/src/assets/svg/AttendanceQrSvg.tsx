import { QRCodeSVG } from 'qrcode.react';

interface AttendanceQrSvgProps {
  value: string;
  size?: number;
  level?: 'L' | 'M' | 'Q' | 'H';
  marginSize?: number;
  bgColor?: string;
  fgColor?: string;
}

export function AttendanceQrSvg({
  value,
  size = 180,
  level = 'M',
  marginSize = 2,
  bgColor = '#FFFFFF',
  fgColor = '#000000',
}: AttendanceQrSvgProps) {
  return (
    <QRCodeSVG
      value={value}
      size={size}
      level={level}
      marginSize={marginSize}
      bgColor={bgColor}
      fgColor={fgColor}
    />
  );
}
