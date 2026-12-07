import MockingProvider from '@/app/MockingProvider';

interface ThemeBodyProps {
  readonly children: React.ReactNode;
  readonly className: string;
}

export default function ThemeBody({ children, className }: Readonly<ThemeBodyProps>) {
  return (
    <body className={className} style={{ backgroundColor: "var(--theme-body-bg)" }}>
      <MockingProvider>{children}</MockingProvider>
    </body>
  );
}
