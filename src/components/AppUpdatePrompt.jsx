import { useEffect, useRef } from "react";
import { useRegisterSW } from "virtual:pwa-register/react";

export default function AppUpdatePrompt() {
  const updateCheckRef = useRef(null);

  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    immediate: true,

    onRegisteredSW(swUrl, registration) {
      console.log("CHSDOSA Service Worker registered:", swUrl);

      if (!registration) return;

      // Check for a new published version immediately.
      registration.update().catch((error) => {
        console.error("CHSDOSA update check failed:", error);
      });

      // Continue checking while the app is open.
      if (updateCheckRef.current) {
        clearInterval(updateCheckRef.current);
      }

      updateCheckRef.current = setInterval(() => {
        if (document.visibilityState === "visible") {
          registration.update().catch((error) => {
            console.error("CHSDOSA update check failed:", error);
          });
        }
      }, 60 * 1000);
    },

    onRegisterError(error) {
      console.error("CHSDOSA Service Worker registration failed:", error);
    },
  });

  useEffect(() => {
    return () => {
      if (updateCheckRef.current) {
        clearInterval(updateCheckRef.current);
      }
    };
  }, []);

  if (!needRefresh) return null;

  return (
    <div
      style={{
        position: "fixed",
        bottom: "20px",
        left: "12px",
        right: "12px",
        zIndex: 99999,
        background: "#0B1F3A",
        color: "#ffffff",
        padding: "20px",
        borderRadius: "16px",
        boxShadow: "0 8px 30px rgba(0,0,0,0.3)",
        fontFamily: "Arial, sans-serif",
        textAlign: "center",
      }}
    >
      <div
        style={{
          fontSize: "17px",
          fontWeight: "800",
          marginBottom: "8px",
        }}
      >
        CHSDOSA UPDATE AVAILABLE
      </div>

      <p
        style={{
          fontSize: "13px",
          lineHeight: "1.5",
          margin: "0 0 15px",
        }}
      >
        A new version of the CHSDOSA Cooperative App
        is ready. Update now to enjoy the latest improvements.
      </p>

      <button
        type="button"
        onClick={() => updateServiceWorker(true)}
        style={{
          width: "100%",
          padding: "13px",
          background: "#D39B32",
          color: "#0B1F3A",
          border: "none",
          borderRadius: "10px",
          fontSize: "14px",
          fontWeight: "900",
          cursor: "pointer",
        }}
      >
        UPDATE NOW
      </button>
    </div>
  );
}