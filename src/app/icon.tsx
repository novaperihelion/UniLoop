import { ImageResponse } from "next/og";

export const size = { width: 192, height: 192 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#e05a3f",
          borderRadius: 44,
          color: "#ffffff",
          fontSize: 108,
          fontWeight: 800,
          fontFamily: "sans-serif",
        }}
      >
        U
      </div>
    ),
    { ...size },
  );
}
