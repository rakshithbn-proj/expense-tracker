// Three stacked cards, drawn with shapes only so ImageResponse needs no font download.
export function AppIconArt({ size, rounded }: { size: number; rounded: boolean }) {
  const unit = size / 16;
  const card = (top: number, background: string) => (
    <div
      style={{
        position: "absolute",
        left: unit * 3,
        top: unit * top,
        width: unit * 10,
        height: unit * 6.4,
        background,
        borderRadius: unit * 1.2,
      }}
    />
  );
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        position: "relative",
        background: "#1b1b1e",
        borderRadius: rounded ? unit * 3.5 : 0,
      }}
    >
      {card(3, "#75736e")}
      {card(4.8, "#f0eeea")}
      {card(6.6, "#e2b98a")}
    </div>
  );
}
