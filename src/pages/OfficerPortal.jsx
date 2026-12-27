import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { createWorker } from "tesseract.js";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { supabase } from "../lib/supabase";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

const APP_LOGO = "/chsdosa-cooperative/chsdosa-icon.png";

const OFFICER_WORKSPACES = {
  PRESIDENT: {
    title: "President's Workspace",
    icon: "👑",
    description: "Oversee cooperative activities and leadership responsibilities.",
    duties: [
      "Cooperative oversight",
      "View leadership reports",
      "Coordinate officer activities",
    ],
  },
  SECRETARY: {
    title: "Secretary's Workspace",
    icon: "📝",
    description: "Manage cooperative records and communication.",
    duties: [
      "Meeting records",
      "Member notices",
      "Official documentation",
    ],
  },
  TREASURER: {
    title: "Treasurer's Workspace",
    icon: "💰",
    description: "Manage authorised financial responsibilities.",
    duties: [
      "Financial records",
      "Deposit verification",
      "Treasury reports",
    ],
  },
  "CUSTOMER CARE": {
    title: "Customer Care Workspace",
    icon: "🤝",
    description: "Support members and handle their enquiries.",
    duties: [
      "Member enquiries",
      "Complaints and feedback",
      "Member support records",
    ],
  },
  "ROOM MONITOR": {
    title: "Room Monitor Workspace",
    icon: "🏛️",
    description: "Support cooperative meeting-room activities.",
    duties: [
      "Meeting-room monitoring",
      "Attendance monitoring",
      "Meeting support",
    ],
  },
};

function normalizePosition(position) {
  return position?.trim().toUpperCase().replace(/_/g, " ") || "";
}

function formatMoney(amount) {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    minimumFractionDigits: 2,
  }).format(Number(amount || 0));
}

function formatDate(date) {
  if (!date) return "Not available";

  return new Date(date).toLocaleString("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function statusColor(status) {
  const value = String(status || "").toLowerCase();

  if (value === "successful" || value === "recorded") return "#16834a";
  if (value === "pending" || value === "scanned") return "#c58a13";

  if (
    value === "failed" ||
    value === "rejected" ||
    value === "manual_review"
  ) {
    return "#d04444";
  }

  return "#64748b";
}

// OCR suggestions are not proof of payment.
function extractReceiptFields(text) {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const findLabelValue = (labels) => {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      for (const label of labels) {
        const expression = new RegExp(
          `^\\s*${label}\\s*[:\\-]?\\s*(.*)$`,
          "i"
        );

        const match = line.match(expression);

        if (match && match[1]?.trim()) {
          return match[1].trim();
        }

        if (match && lines[i + 1]) {
          return lines[i + 1].trim();
        }
      }
    }

    return "";
  };

  const senderName = findLabelValue([
    "sender name",
    "sender",
    "account name",
    "account holder",
    "from name",
    "from",
    "depositor",
  ]);

  const sendingBank = findLabelValue([
    "sender bank",
    "sending bank",
    "from bank",
    "bank name",
    "source bank",
    "financial institution",
  ]);

  const reference = findLabelValue([
    "transaction reference",
    "transaction ref",
    "reference number",
    "reference",
    "transaction id",
    "session id",
    "nip session id",
    "receipt number",
    "receipt no",
  ]);

  const amountLabel = findLabelValue([
    "transaction amount",
    "transfer amount",
    "amount sent",
    "amount transferred",
    "amount",
  ]);

  const amountMatch =
    amountLabel.match(/(?:₦|NGN|N)?\s*([\d,]+(?:\.\d{1,2})?)/i) ||
    text.match(/(?:₦|NGN)\s*([\d,]+(?:\.\d{1,2})?)/i);

  const dateTimeMatch = text.match(
    /\b(?:\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}(?:\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?)?|\d{4}[\/.-]\d{1,2}[\/.-]\d{1,2}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?)\b/i
  );

  return {
    sender_name: senderName || null,
    sending_bank: sendingBank || null,
    amount: amountMatch
      ? Number(amountMatch[1].replace(/,/g, ""))
      : null,
    transaction_reference: reference || null,
    transaction_datetime: dateTimeMatch?.[0] || null,
    raw_text: text,
  };
}

async function prepareReceiptForOCR(url, fileType) {
  if (!fileType?.includes("pdf")) {
    return url;
  }

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error("Unable to open the PDF receipt.");
  }

  const pdfData = await response.arrayBuffer();

  const pdf = await pdfjsLib.getDocument({
    data: pdfData,
  }).promise;

  if (!pdf.numPages) {
    throw new Error("The PDF receipt has no readable pages.");
  }

  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 2 });

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error("Could not prepare the PDF for scanning.");
  }

  canvas.width = viewport.width;
  canvas.height = viewport.height;

  await page.render({
    canvasContext: context,
    viewport,
  }).promise;

  return canvas.toDataURL("image/png");
}

export default function OfficerPortal() {
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [position, setPosition] = useState(null);
  const [memberName, setMemberName] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const [ledger, setLedger] = useState([]);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [ledgerError, setLedgerError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);

  const [receiptRecords, setReceiptRecords] = useState([]);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [receiptError, setReceiptError] = useState("");
  const [scanningIds, setScanningIds] = useState([]);
  const [scanMessages, setScanMessages] = useState({});

  // Each deposit has its own review form.
  const [reviewInputs, setReviewInputs] = useState({});
  const [processingIds, setProcessingIds] = useState([]);
  const [reviewMessages, setReviewMessages] = useState({});

  const [darkMode, setDarkMode] = useState(() => {
    return localStorage.getItem("chsdosa-dark-mode") === "true";
  });

  useEffect(() => {
    const updateTheme = () => {
      setDarkMode(
        localStorage.getItem("chsdosa-dark-mode") === "true"
      );
    };

    window.addEventListener("storage", updateTheme);

    return () => window.removeEventListener("storage", updateTheme);
  }, []);

  const loadFinancialLedger = async () => {
    setLedgerLoading(true);
    setLedgerError("");

    try {
      const { data, error } = await supabase.rpc(
        "get_treasurer_financial_ledger"
      );

      if (error) throw error;

      setLedger(Array.isArray(data) ? data : []);
      setLastUpdated(new Date());
    } catch (error) {
      console.error("FINANCIAL LEDGER ERROR:", error);

      setLedgerError(
        error.message || "Unable to load the financial ledger."
      );
    } finally {
      setLedgerLoading(false);
    }
  };

  const updateReviewInput = (depositId, field, value) => {
    setReviewInputs((previous) => ({
      ...previous,
      [depositId]: {
        ...previous[depositId],
        [field]: value,
      },
    }));
  };

  const getReviewInput = (record, field) => {
    const saved = reviewInputs[record.id] || {};

    if (saved[field] !== undefined) {
      return saved[field];
    }

    if (field === "actualReceived") {
      return String(record.receipt_amount ?? "");
    }

    if (field === "bankFee") {
      return "0";
    }

    return "";
  };

  // Load deposit records and their original receipt files.
  const loadReceiptInbox = async () => {
    setReceiptLoading(true);
    setReceiptError("");

    try {
      const { data, error } = await supabase
        .from("deposit_requests")
        .select(`
          id,
          member_id,
          receipt_amount,
          sender_name,
          transfer_reference,
          receipt_path,
          status,
          created_at,
          receipt_ocr_status,
          receipt_ocr_data,
          receipt_ocr_confidence,
          receipt_ocr_error,
          receipt_ocr_scanned_at,
          duplicate_reference_detected,
          duplicate_reference_of,
          duplicate_reference_value,
          actual_received_amount,
          bank_fee,
          credited_amount,
          review_note,
          verified_at,
          verified_by,
          transaction_id
        `)
        .order("created_at", { ascending: false });

      if (error) throw error;

      const records = Array.isArray(data) ? data : [];

      const recordsWithUrls = await Promise.all(
        records.map(async (record) => {
          if (!record.receipt_path) {
            return {
              ...record,
              receipt_url: null,
            };
          }

          const { data: signed, error: signedError } =
            await supabase.storage
              .from("deposit-receipts")
              .createSignedUrl(record.receipt_path, 300);

          if (signedError) {
            console.error(
              "RECEIPT SIGNED URL ERROR:",
              signedError
            );
          }

          return {
            ...record,
            receipt_url: signed?.signedUrl || null,
          };
        })
      );

      setReceiptRecords(recordsWithUrls);

      // Scan only pending OCR records.
      for (const record of recordsWithUrls) {
        if (
          record.receipt_url &&
          record.receipt_ocr_status === "pending"
        ) {
          await scanReceipt(record);
        }
      }
    } catch (error) {
      console.error("RECEIPT INBOX ERROR:", error);

      setReceiptError(
        error.message || "Unable to load receipt records."
      );
    } finally {
      setReceiptLoading(false);
    }
  };

  const scanReceipt = async (record) => {
    if (!record?.id || !record?.receipt_url) return;

    if (scanningIds.includes(record.id)) return;

    setScanningIds((previous) => [...previous, record.id]);

    setScanMessages((previous) => ({
      ...previous,
      [record.id]: "Preparing receipt for scanning...",
    }));

    let worker = null;

    try {
      const fileType = record.receipt_path
        ?.split(".")
        .pop()
        ?.toLowerCase();

      const imageForOCR = await prepareReceiptForOCR(
        record.receipt_url,
        fileType === "pdf" ? "application/pdf" : "image"
      );

      setScanMessages((previous) => ({
        ...previous,
        [record.id]: "Reading receipt locally...",
      }));

      worker = await createWorker("eng");

      const result = await worker.recognize(imageForOCR);

      const extractedText = result?.data?.text || "";
      const confidence = Number(result?.data?.confidence || 0);

      if (!extractedText.trim()) {
        throw new Error("No readable text was found on this receipt.");
      }

      const extracted = extractReceiptFields(extractedText);

      const { error: saveError } = await supabase.rpc(
        "save_deposit_receipt_ocr",
        {
          p_deposit_id: record.id,
          p_ocr_data: extracted,
          p_confidence: confidence,
          p_error: null,
        }
      );

      if (saveError) throw saveError;

      setScanMessages((previous) => ({
        ...previous,
        [record.id]:
          "OCR scan saved. Independent bank verification is still required.",
      }));

      const { data: updated, error: refreshError } = await supabase
        .from("deposit_requests")
        .select(`
          id,
          receipt_ocr_status,
          receipt_ocr_data,
          receipt_ocr_confidence,
          receipt_ocr_error,
          receipt_ocr_scanned_at,
          duplicate_reference_detected,
          duplicate_reference_of,
          duplicate_reference_value
        `)
        .eq("id", record.id)
        .maybeSingle();

      if (!refreshError && updated) {
        setReceiptRecords((previous) =>
          previous.map((item) =>
            item.id === record.id
              ? { ...item, ...updated }
              : item
          )
        );
      }
    } catch (error) {
      console.error("RECEIPT OCR ERROR:", error);

      const message =
        error.message || "Receipt scanning failed.";

      setScanMessages((previous) => ({
        ...previous,
        [record.id]: `${message} Manual review is required.`,
      }));

      try {
        const { error: saveError } = await supabase.rpc(
          "save_deposit_receipt_ocr",
          {
            p_deposit_id: record.id,
            p_ocr_data: null,
            p_confidence: null,
            p_error: message,
          }
        );

        if (saveError) {
          console.error("OCR FAILURE RECORD ERROR:", saveError);
        }
      } catch (saveError) {
        console.error("OCR FAILURE RECORD ERROR:", saveError);
      }

      setReceiptRecords((previous) =>
        previous.map((item) =>
          item.id === record.id
            ? {
                ...item,
                receipt_ocr_status: "manual_review",
                receipt_ocr_error: message,
              }
            : item
        )
      );
    } finally {
      if (worker) {
        try {
          await worker.terminate();
        } catch (error) {
          console.error("OCR WORKER CLEANUP ERROR:", error);
        }
      }

      setScanningIds((previous) =>
        previous.filter((id) => id !== record.id)
      );
    }
  };

  // Approve or reject through the protected database function.
  const reviewDeposit = async (record, decision) => {
    if (!record?.id) return;

    if (processingIds.includes(record.id)) return;

    if (record.status !== "pending") {
      setReviewMessages((previous) => ({
        ...previous,
        [record.id]: "This deposit is no longer pending review.",
      }));
      return;
    }

    const input = reviewInputs[record.id] || {};
    const note = String(input.note || "").trim();

    let actualReceivedAmount = null;
    let bankFee = 0;

    if (decision === "reject") {
      if (!note) {
        setReviewMessages((previous) => ({
          ...previous,
          [record.id]: "Please enter a reason for rejecting this payment.",
        }));
        return;
      }

      if (
        !window.confirm(
          "Are you sure you want to reject this deposit? This action will be recorded."
        )
      ) {
        return;
      }
    }

    if (decision === "approve") {
      if (
        record.duplicate_reference_detected ||
        record.duplicate_reference_of
      ) {
        setReviewMessages((previous) => ({
          ...previous,
          [record.id]:
            "Approval blocked: this deposit has been flagged as a duplicate.",
        }));
        return;
      }

      actualReceivedAmount = Number(input.actualReceived);
      bankFee = Number(input.bankFee);

      if (
        !Number.isFinite(actualReceivedAmount) ||
        actualReceivedAmount <= 0
      ) {
        setReviewMessages((previous) => ({
          ...previous,
          [record.id]: "Enter a valid actual amount received.",
        }));
        return;
      }

      if (
        actualReceivedAmount !== Number(record.receipt_amount)
      ) {
        setReviewMessages((previous) => ({
          ...previous,
          [record.id]:
            "The actual amount must match the submitted receipt amount. Investigate any difference first.",
        }));
        return;
      }

      if (!Number.isFinite(bankFee) || bankFee < 0) {
        setReviewMessages((previous) => ({
          ...previous,
          [record.id]: "Enter a valid bank fee.",
        }));
        return;
      }

      if (
        !window.confirm(
          `Confirm that ₦${actualReceivedAmount.toLocaleString(
            "en-NG"
          )} has entered the cooperative bank account and approve this deposit?`
        )
      ) {
        return;
      }
    }

    setProcessingIds((previous) => [...previous, record.id]);

    setReviewMessages((previous) => ({
      ...previous,
      [record.id]: "Submitting your review...",
    }));

    try {
      const { error } = await supabase.rpc(
        "review_wema_deposit",
        {
          p_deposit_id: record.id,
          p_decision: decision,
          p_actual_received_amount: actualReceivedAmount,
          p_bank_fee: bankFee,
          p_note: note || null,
        }
      );

      if (error) throw error;

      setReviewMessages((previous) => ({
        ...previous,
        [record.id]:
          decision === "approve"
            ? "Payment approved and credited successfully."
            : "Payment rejected successfully.",
      }));

      // Reload both the deposit history and financial ledger.
      await Promise.all([
        loadReceiptInbox(),
        loadFinancialLedger(),
      ]);
    } catch (error) {
      console.error("DEPOSIT REVIEW ERROR:", error);

      setReviewMessages((previous) => ({
        ...previous,
        [record.id]:
          error.message || "Unable to process this deposit.",
      }));
    } finally {
      setProcessingIds((previous) =>
        previous.filter((id) => id !== record.id)
      );
    }
  };

  useEffect(() => {
    let mounted = true;
    let channel = null;
    let authSubscription = null;

    const checkAssignment = async (userId) => {
      if (!userId) {
        if (mounted) {
          setPosition(null);
          setLoading(false);
          navigate("/login", { replace: true });
        }
        return;
      }

      const { data, error } = await supabase
        .from("officer_assignments")
        .select("position")
        .eq("member_id", userId)
        .maybeSingle();

      if (!mounted) return;

      if (error) {
        console.error("OFFICER PORTAL ACCESS ERROR:", error);

        setPosition(null);
        setErrorMessage(
          "We could not verify your officer assignment. Please try again."
        );
        setLoading(false);
        return;
      }

      const assignedPosition = normalizePosition(data?.position);

      if (!OFFICER_WORKSPACES[assignedPosition]) {
        setPosition(null);
        setLedger([]);
        setReceiptRecords([]);
        setLoading(false);
        navigate("/dashboard", { replace: true });
        return;
      }

      setPosition(assignedPosition);
      setLoading(false);
      setErrorMessage("");

      if (
        ["TREASURER", "PRESIDENT", "SECRETARY"].includes(
          assignedPosition
        )
      ) {
        await loadFinancialLedger();
      } else {
        setLedger([]);
      }

      if (assignedPosition === "TREASURER") {
        await loadReceiptInbox();
      } else {
        setReceiptRecords([]);
      }
    };

    const startPortal = async () => {
      const {
        data: { session },
        error,
      } = await supabase.auth.getSession();

      if (!mounted) return;

      if (error || !session?.user) {
        navigate("/login", { replace: true });
        setLoading(false);
        return;
      }

      const currentUserId = session.user.id;

      const { data: member, error: memberError } = await supabase
        .from("members")
        .select("full_name")
        .eq("id", currentUserId)
        .maybeSingle();

      if (!mounted) return;

      if (memberError) {
        console.error(
          "OFFICER MEMBER PROFILE ERROR:",
          memberError
        );
      }

      setMemberName(member?.full_name || "Officer");

      await checkAssignment(currentUserId);

      if (!mounted) return;

      channel = supabase
        .channel(`officer-portal-access-${currentUserId}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "officer_assignments",
            filter: `member_id=eq.${currentUserId}`,
          },
          async () => {
            if (mounted) {
              await checkAssignment(currentUserId);
            }
          }
        )
        .subscribe();
    };

    startPortal();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;

      if (event === "SIGNED_OUT" || !session?.user) {
        setPosition(null);
        setLedger([]);
        setReceiptRecords([]);
        navigate("/login", { replace: true });
      }
    });

    authSubscription = subscription;

    return () => {
      mounted = false;

      if (channel) supabase.removeChannel(channel);
      if (authSubscription) authSubscription.unsubscribe();
    };
  }, [navigate]);

  const workspace = position
    ? OFFICER_WORKSPACES[position]
    : null;

  const theme = darkMode
    ? {
        pageBackground: "linear-gradient(180deg, #06120d, #0c1d15)",
        text: "#ffffff",
        muted: "#b7c8bd",
        accent: "#f4c84d",
        card: "#10251a",
        cardBorder: "#234432",
        divider: "#234432",
        backButton: "#f4c84d",
        active: "#7ee2a8",
        securityBackground: "#302813",
        securityBorder: "#735e24",
        securityText: "#f5df9b",
        futureBackground: "#10251a",
        futureBorder: "#735e24",
        secondaryBackground: "#14291f",
        secondaryText: "#f4c84d",
        footer: "#718278",
        ledgerBackground: "#10251a",
        ledgerMutedBackground: "#14291f",
      }
    : {
        pageBackground: "linear-gradient(180deg, #f4f8f3, #eaf1eb)",
        text: "#173522",
        muted: "#68766d",
        accent: "#176b3a",
        card: "#ffffff",
        cardBorder: "#e0e9e1",
        divider: "#edf1ed",
        backButton: "#176b3a",
        active: "#176b3a",
        securityBackground: "#fff6df",
        securityBorder: "#ead69b",
        securityText: "#594719",
        futureBackground: "#e4f3e8",
        futureBorder: "#9bc8a8",
        secondaryBackground: "#ffffff",
        secondaryText: "#176b3a",
        footer: "#849187",
        ledgerBackground: "#ffffff",
        ledgerMutedBackground: "#f4f8f4",
      };

  if (loading) {
    return (
      <div
        style={{
          ...styles.centerPage,
          background: theme.pageBackground,
          color: theme.text,
        }}
      >
        <img src={APP_LOGO} alt="CHSDOSA" style={styles.logo} />
        <h3>Verifying officer access...</h3>
        <p style={{ color: theme.muted }}>Please wait.</p>
      </div>
    );
  }

  if (errorMessage) {
    return (
      <div
        style={{
          ...styles.centerPage,
          background: theme.pageBackground,
          color: theme.text,
        }}
      >
        <h2>Unable to open Officer Portal</h2>
        <p style={{ color: theme.muted }}>{errorMessage}</p>

        <button
          style={styles.primaryButton}
          onClick={() => window.location.reload()}
        >
          Try Again
        </button>

        <button
          style={{
            ...styles.secondaryButton,
            background: theme.secondaryBackground,
            color: theme.secondaryText,
            borderColor: theme.cardBorder,
          }}
          onClick={() => navigate("/dashboard")}
        >
          Return to Dashboard
        </button>
      </div>
    );
  }

  if (!workspace) return null;

  const canViewLedger = [
    "TREASURER",
    "PRESIDENT",
    "SECRETARY",
  ].includes(position);

  const depositCount = ledger.filter(
    (item) => item.entry_type === "wema_deposit"
  ).length;

  const feeCount = ledger.filter(
    (item) => item.entry_type === "bank_fee"
  ).length;

  const pendingCount = receiptRecords.filter(
    (record) => record.status === "pending"
  ).length;

  const successfulCount = receiptRecords.filter(
    (record) => record.status === "successful"
  ).length;

  const rejectedCount = receiptRecords.filter(
    (record) => record.status === "failed"
  ).length;

  return (
    <div
      style={{
        ...styles.page,
        background: theme.pageBackground,
        color: theme.text,
      }}
    >
      <div style={styles.container}>
        <button
          style={{
            ...styles.backButton,
            color: theme.backButton,
          }}
          onClick={() => navigate("/dashboard")}
        >
          ← Back to Dashboard
        </button>

        <div style={styles.header}>
          <img src={APP_LOGO} alt="CHSDOSA" style={styles.logo} />

          <p style={styles.brand}>CHSDOSA COOPERATIVE SOCIETY</p>
          <h1>Officer Portal</h1>

          <p
            style={{
              ...styles.subtitle,
              color: theme.muted,
            }}
          >
            Welcome, {memberName}
          </p>
        </div>

        <div style={styles.positionCard}>
          <span style={styles.positionIcon}>{workspace.icon}</span>

          <div>
            <p style={styles.label}>YOUR ASSIGNED POSITION</p>
            <h2>{position}</h2>

            <span
              style={{
                ...styles.activeTag,
                color: theme.active,
              }}
            >
              Active Assignment
            </span>
          </div>
        </div>

        <div
          style={{
            ...styles.workspaceCard,
            background: theme.card,
            borderColor: theme.cardBorder,
          }}
        >
          <h2>{workspace.title}</h2>

          <p
            style={{
              ...styles.description,
              color: theme.muted,
            }}
          >
            {workspace.description}
          </p>

          <h3>Your Responsibilities</h3>

          {workspace.duties.map((duty) => (
            <div
              key={duty}
              style={{
                ...styles.dutyRow,
                borderColor: theme.divider,
              }}
            >
              <span
                style={{
                  ...styles.check,
                  color: theme.accent,
                }}
              >
                ✓
              </span>
              <span>{duty}</span>
            </div>
          ))}
        </div>

        {position === "TREASURER" && (
          <div
            style={{
              ...styles.securityNotice,
              background: theme.securityBackground,
              borderColor: theme.securityBorder,
              color: theme.securityText,
            }}
          >
            <strong>Financial permission notice</strong>

            <p>
              Only authorised officers can approve or reject deposits.
              Approval credits the member's account after verification.
            </p>

            <p>
              Receipt OCR only reads information printed on the
              uploaded receipt. It cannot confirm that money entered
              the cooperative bank account.
            </p>

            <p>
              Never approve a payment based only on a screenshot or
              OCR result. Confirm the transaction independently.
            </p>
          </div>
        )}

        {/* TREASURER RECEIPT INBOX */}

        {position === "TREASURER" && (
          <section
            style={{
              ...styles.ledgerSection,
              background: theme.ledgerBackground,
              borderColor: theme.cardBorder,
            }}
          >
            <div style={styles.ledgerHeader}>
              <div>
                <h2 style={{ margin: "0 0 5px" }}>
                  🧾 Deposit Receipt Inbox
                </h2>

                <p
                  style={{
                    color: theme.muted,
                    fontSize: "12px",
                    margin: 0,
                  }}
                >
                  Review receipts, verify payments and process deposits
                </p>
              </div>

              <button
                type="button"
                onClick={loadReceiptInbox}
                disabled={receiptLoading}
                style={{
                  ...styles.refreshButton,
                  opacity: receiptLoading ? 0.6 : 1,
                }}
              >
                {receiptLoading ? "Loading..." : "↻ Refresh receipts"}
              </button>
            </div>

            <div style={styles.reviewStats}>
              <div style={styles.reviewStat}>
                <span>Pending</span>
                <strong>{pendingCount}</strong>
              </div>

              <div style={styles.reviewStat}>
                <span>Approved</span>
                <strong>{successfulCount}</strong>
              </div>

              <div style={styles.reviewStat}>
                <span>Rejected</span>
                <strong>{rejectedCount}</strong>
              </div>
            </div>

            <div
              style={{
                ...styles.ocrWarning,
                background: theme.securityBackground,
                borderColor: theme.securityBorder,
                color: theme.securityText,
              }}
            >
              <strong>OCR IS NOT BANK VERIFICATION</strong>
              <p>
                Extracted names, banks, amounts, references and dates
                are computer readings of the receipt image. Check the
                actual bank transaction independently before approval.
              </p>
            </div>

            {receiptError && (
              <div style={styles.ledgerError}>
                <strong>Unable to load receipt inbox</strong>
                <p>{receiptError}</p>
              </div>
            )}

            {receiptLoading && receiptRecords.length === 0 && (
              <p style={{ color: theme.muted, textAlign: "center" }}>
                Loading receipt records...
              </p>
            )}

            {!receiptLoading &&
              !receiptError &&
              receiptRecords.length === 0 && (
                <p style={{ color: theme.muted, textAlign: "center" }}>
                  No deposit receipts found.
                </p>
              )}

            {receiptRecords.map((record) => {
              const ocr = record.receipt_ocr_data || {};
              const isScanning = scanningIds.includes(record.id);
              const isProcessing = processingIds.includes(record.id);

              const isDuplicate =
                Boolean(record.duplicate_reference_detected) ||
                Boolean(record.duplicate_reference_of);

              const isPending = record.status === "pending";

              return (
                <article
                  key={record.id}
                  style={{
                    ...styles.receiptCard,
                    background: theme.ledgerMutedBackground,
                    borderColor: isDuplicate
                      ? "#d04444"
                      : theme.cardBorder,
                  }}
                >
                  <div style={styles.recordTop}>
                    <strong>Deposit receipt</strong>

                    <span
                      style={{
                        ...styles.statusTag,
                        background: statusColor(record.status),
                      }}
                    >
                      {record.status || "Unknown status"}
                    </span>
                  </div>

                  <p style={{ color: theme.muted, fontSize: "11px" }}>
                    Submitted: {formatDate(record.created_at)}
                  </p>

                  {isDuplicate && (
                    <div style={styles.duplicateWarning}>
                      <strong>⚠ DUPLICATE REFERENCE WARNING</strong>

                      <p>
                        This deposit has been flagged as a possible
                        duplicate. Approval is blocked.
                      </p>

                      {record.duplicate_reference_value && (
                        <p>
                          <strong>Duplicate reference:</strong>{" "}
                          {record.duplicate_reference_value}
                        </p>
                      )}

                      {record.duplicate_reference_of && (
                        <p>
                          <strong>Original deposit ID:</strong>{" "}
                          {record.duplicate_reference_of}
                        </p>
                      )}
                    </div>
                  )}

                  <div style={styles.receiptPreview}>
                    {record.receipt_url ? (
                      record.receipt_path
                        ?.toLowerCase()
                        .endsWith(".pdf") ? (
                        <iframe
                          title="Original uploaded receipt PDF"
                          src={record.receipt_url}
                          style={styles.receiptFrame}
                        />
                      ) : (
                        <a
                          href={record.receipt_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <img
                            src={record.receipt_url}
                            alt="Original uploaded bank receipt"
                            style={styles.receiptImage}
                          />
                        </a>
                      )
                    ) : (
                      <p style={{ color: theme.muted }}>
                        Receipt preview unavailable. Refresh to try again.
                      </p>
                    )}
                  </div>

                  <div style={styles.recordDetails}>
                    <h3 style={{ marginBottom: "8px" }}>
                      Extracted receipt information
                    </h3>

                    <div style={styles.extractedGrid}>
                      <div>
                        <span style={styles.fieldLabel}>Sender name</span>
                        <strong>{ocr.sender_name || "Not detected"}</strong>
                      </div>

                      <div>
                        <span style={styles.fieldLabel}>Sending bank</span>
                        <strong>{ocr.sending_bank || "Not detected"}</strong>
                      </div>

                      <div>
                        <span style={styles.fieldLabel}>Amount on receipt</span>
                        <strong>
                          {ocr.amount !== null && ocr.amount !== undefined
                            ? formatMoney(ocr.amount)
                            : "Not detected"}
                        </strong>
                      </div>

                      <div>
                        <span style={styles.fieldLabel}>
                          Transaction reference
                        </span>
                        <strong>
                          {ocr.transaction_reference || "Not detected"}
                        </strong>
                      </div>

                      <div>
                        <span style={styles.fieldLabel}>
                          Transaction date/time
                        </span>
                        <strong>
                          {ocr.transaction_datetime || "Not detected"}
                        </strong>
                      </div>

                      <div>
                        <span style={styles.fieldLabel}>OCR confidence</span>
                        <strong>
                          {record.receipt_ocr_confidence !== null &&
                          record.receipt_ocr_confidence !== undefined
                            ? `${Number(
                                record.receipt_ocr_confidence
                              ).toFixed(1)}%`
                            : "Not available"}
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div style={styles.manualWarning}>
                    <strong>Member-submitted information (unverified)</strong>

                    <p>
                      Amount: {formatMoney(record.receipt_amount)}
                    </p>

                    <p>
                      Sender name: {record.sender_name || "Not provided"}
                    </p>

                    <p>
                      Reference:{" "}
                      {record.transfer_reference || "Not provided"}
                    </p>
                  </div>

                  {record.receipt_ocr_error && (
                    <p style={styles.ocrError}>
                      Scan issue: {record.receipt_ocr_error}
                    </p>
                  )}

                  {scanMessages[record.id] && (
                    <p style={styles.messageText}>
                      {scanMessages[record.id]}
                    </p>
                  )}

                  {(record.receipt_ocr_status === "pending" ||
                    record.receipt_ocr_status === "manual_review") && (
                    <button
                      type="button"
                      disabled={isScanning || !record.receipt_url}
                      onClick={() => scanReceipt(record)}
                      style={{
                        ...styles.refreshButton,
                        width: "100%",
                        marginTop: "12px",
                        opacity: isScanning ? 0.6 : 1,
                      }}
                    >
                      {isScanning
                        ? "Scanning receipt..."
                        : "↻ Scan / Retry OCR"}
                    </button>
                  )}

                  {/* REVIEW HISTORY */}

                  {record.status !== "pending" && (
                    <div style={styles.reviewHistory}>
                      <strong>
                        {record.status === "successful"
                          ? "Payment approved"
                          : "Payment rejected"}
                      </strong>

                      {record.actual_received_amount !== null &&
                        record.actual_received_amount !== undefined && (
                          <p>
                            Actual received:{" "}
                            {formatMoney(record.actual_received_amount)}
                          </p>
                        )}

                      {record.bank_fee !== null &&
                        record.bank_fee !== undefined && (
                          <p>
                            Bank fee: {formatMoney(record.bank_fee)}
                          </p>
                        )}

                      {record.credited_amount !== null &&
                        record.credited_amount !== undefined && (
                          <p>
                            Amount credited:{" "}
                            {formatMoney(record.credited_amount)}
                          </p>
                        )}

                      {record.review_note && (
                        <p>
                          Review note: {record.review_note}
                        </p>
                      )}

                      <p>
                        Reviewed: {formatDate(record.verified_at)}
                      </p>

                      {record.transaction_id && (
                        <p style={{ overflowWrap: "anywhere" }}>
                          Transaction ID: {record.transaction_id}
                        </p>
                      )}
                    </div>
                  )}

                  {/* APPROVAL AND REJECTION FORM */}

                  {isPending && (
                    <div style={styles.approvalPanel}>
                      <h3>Payment Review</h3>

                      {isDuplicate ? (
                        <div style={styles.blockedApproval}>
                          Approval is disabled because this deposit
                          is flagged as a duplicate. Investigate the
                          original transaction before taking action.
                        </div>
                      ) : (
                        <>
                          <p style={styles.formHint}>
                            Confirm the money has entered the cooperative
                            Wema account before approving.
                          </p>

                          <label style={styles.inputLabel}>
                            Actual amount received (₦)
                          </label>

                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={getReviewInput(
                              record,
                              "actualReceived"
                            )}
                            onChange={(event) =>
                              updateReviewInput(
                                record.id,
                                "actualReceived",
                                event.target.value
                              )
                            }
                            disabled={isProcessing}
                            style={styles.reviewInput}
                            placeholder="Enter actual amount received"
                          />

                          <label style={styles.inputLabel}>
                            Bank fee paid by cooperative (₦)
                          </label>

                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={getReviewInput(record, "bankFee")}
                            onChange={(event) =>
                              updateReviewInput(
                                record.id,
                                "bankFee",
                                event.target.value
                              )
                            }
                            disabled={isProcessing}
                            style={styles.reviewInput}
                            placeholder="Enter bank fee"
                          />
                        </>
                      )}

                      <label style={styles.inputLabel}>
                        Review note / rejection reason
                      </label>

                      <textarea
                        rows="3"
                        value={getReviewInput(record, "note")}
                        onChange={(event) =>
                          updateReviewInput(
                            record.id,
                            "note",
                            event.target.value
                          )
                        }
                        disabled={isProcessing}
                        style={styles.reviewTextarea}
                        placeholder="Enter a rejection reason or optional approval note..."
                      />

                      <div style={styles.reviewButtons}>
                        {!isDuplicate && (
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() =>
                              reviewDeposit(record, "approve")
                            }
                            style={{
                              ...styles.approveButton,
                              opacity: isProcessing ? 0.6 : 1,
                            }}
                          >
                            {isProcessing
                              ? "Processing..."
                              : "✓ Approve and Credit"}
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isProcessing}
                          onClick={() =>
                            reviewDeposit(record, "reject")
                          }
                          style={{
                            ...styles.rejectButton,
                            opacity: isProcessing ? 0.6 : 1,
                          }}
                        >
                          {isProcessing
                            ? "Processing..."
                            : "✕ Reject Payment"}
                        </button>
                      </div>

                      {isDuplicate && (
                        <p style={styles.formHint}>
                          You may reject this deposit with a reason,
                          but approval is not available.
                        </p>
                      )}

                      {reviewMessages[record.id] && (
                        <div style={styles.reviewMessage}>
                          {reviewMessages[record.id]}
                        </div>
                      )}
                    </div>
                  )}

                  <p
                    style={{
                      color: theme.muted,
                      fontSize: "10px",
                      overflowWrap: "anywhere",
                    }}
                  >
                    Deposit ID: {record.id}
                  </p>
                </article>
              );
            })}
          </section>
        )}

        {/* PERMANENT WEMA FINANCIAL LEDGER */}

        {canViewLedger && (
          <div
            style={{
              ...styles.ledgerSection,
              background: theme.ledgerBackground,
              borderColor: theme.cardBorder,
            }}
          >
            <div style={styles.ledgerHeader}>
              <div>
                <h2 style={{ margin: "0 0 5px" }}>
                  💰 Wema Financial Ledger
                </h2>

                <p
                  style={{
                    color: theme.muted,
                    fontSize: "12px",
                    margin: 0,
                  }}
                >
                  Permanent deposit and bank-fee records
                </p>
              </div>

              <button
                type="button"
                onClick={loadFinancialLedger}
                disabled={ledgerLoading}
                style={{
                  ...styles.refreshButton,
                  opacity: ledgerLoading ? 0.6 : 1,
                }}
              >
                {ledgerLoading ? "Loading..." : "↻ Refresh"}
              </button>
            </div>

            <div style={styles.ledgerStats}>
              <div
                style={{
                  ...styles.statCard,
                  background: theme.ledgerMutedBackground,
                  borderColor: theme.cardBorder,
                }}
              >
                <span style={{ color: theme.muted }}>
                  Deposit records
                </span>
                <strong>{depositCount}</strong>
              </div>

              <div
                style={{
                  ...styles.statCard,
                  background: theme.ledgerMutedBackground,
                  borderColor: theme.cardBorder,
                }}
              >
                <span style={{ color: theme.muted }}>
                  Bank fee records
                </span>
                <strong>{feeCount}</strong>
              </div>
            </div>

            {lastUpdated && (
              <p
                style={{
                  color: theme.muted,
                  fontSize: "10px",
                  marginTop: "12px",
                }}
              >
                Last updated: {formatDate(lastUpdated)}
              </p>
            )}

            {ledgerError && (
              <div style={styles.ledgerError}>
                <strong>Unable to load ledger</strong>
                <p>{ledgerError}</p>

                <button
                  type="button"
                  onClick={loadFinancialLedger}
                  style={styles.retryButton}
                >
                  Try Again
                </button>
              </div>
            )}

            {ledgerLoading && ledger.length === 0 && (
              <p
                style={{
                  color: theme.muted,
                  textAlign: "center",
                  padding: "20px 5px",
                }}
              >
                Loading financial records...
              </p>
            )}

            {!ledgerLoading &&
              !ledgerError &&
              ledger.length === 0 && (
                <div
                  style={{
                    textAlign: "center",
                    padding: "25px 10px",
                    color: theme.muted,
                  }}
                >
                  <div style={{ fontSize: "30px" }}>📂</div>
                  <strong>No Wema records found</strong>
                  <p style={{ fontSize: "12px" }}>
                    Financial records will appear here when available
                    to your authorized account.
                  </p>
                </div>
              )}

            {ledger.map((item) => (
              <div
                key={`${item.entry_type}-${item.entry_id}`}
                style={{
                  ...styles.ledgerRecord,
                  background: theme.ledgerMutedBackground,
                  borderColor: theme.cardBorder,
                }}
              >
                <div style={styles.recordTop}>
                  <strong>
                    {item.entry_type === "wema_deposit"
                      ? "🏦 Wema Bank Deposit"
                      : "📉 Bank Fee Expense"}
                  </strong>

                  <span
                    style={{
                      ...styles.statusTag,
                      background: statusColor(item.status),
                    }}
                  >
                    {item.status}
                  </span>
                </div>

                <h3 style={styles.recordAmount}>
                  {formatMoney(item.amount)}
                </h3>

                <p style={{ margin: "5px 0" }}>
                  <strong>Member:</strong>{" "}
                  {item.member_name || "Unknown member"}
                </p>

                <p style={{ margin: "5px 0" }}>
                  <strong>Reference:</strong>{" "}
                  {item.reference || "Not available"}
                </p>

                {item.description && (
                  <p
                    style={{
                      color: theme.muted,
                      fontSize: "12px",
                      margin: "5px 0",
                    }}
                  >
                    {item.description}
                  </p>
                )}

                <p
                  style={{
                    color: theme.muted,
                    fontSize: "11px",
                    margin: "8px 0 0",
                  }}
                >
                  Recorded: {formatDate(item.created_at)}
                </p>
              </div>
            ))}
          </div>
        )}

        <div
          style={{
            ...styles.futureCard,
            background: theme.futureBackground,
            borderColor: theme.futureBorder,
          }}
        >
          <h3>Officer Functions</h3>

          <p style={{ color: theme.muted }}>
            This is the foundation of your officer workspace.
            Additional functions will be added here gradually.
          </p>

          <span style={{ color: theme.accent }}>
            More officer tools coming soon
          </span>
        </div>

        <button
          style={styles.primaryButton}
          onClick={() => navigate("/dashboard")}
        >
          Return to Member Dashboard
        </button>

        <p
          style={{
            ...styles.footer,
            color: theme.footer,
          }}
        >
          CHSDOSA Cooperative Society • Leadership with Integrity,
          Unity and Progress
        </p>
      </div>
    </div>
  );
}

const styles = {
  page: {
    minHeight: "100vh",
    padding: "20px 14px 35px",
    boxSizing: "border-box",
    fontFamily: "Arial, sans-serif",
    transition: "background 0.3s ease, color 0.3s ease",
  },

  container: {
    maxWidth: "600px",
    margin: "0 auto",
  },

  centerPage: {
    minHeight: "100vh",
    padding: "25px",
    display: "flex",
    flexDirection: "column",
    justifyContent: "center",
    alignItems: "center",
    textAlign: "center",
    fontFamily: "Arial, sans-serif",
    boxSizing: "border-box",
  },

  header: {
    textAlign: "center",
    padding: "22px 10px",
  },

  logo: {
    width: "65px",
    height: "65px",
    objectFit: "contain",
    borderRadius: "15px",
    background: "#ffffff",
    padding: "4px",
  },

  brand: {
    fontSize: "10px",
    fontWeight: "800",
    letterSpacing: "1px",
    color: "#176b3a",
  },

  subtitle: {
    fontSize: "13px",
  },

  backButton: {
    border: "none",
    background: "transparent",
    fontWeight: "700",
    padding: "8px 0",
    cursor: "pointer",
  },

  positionCard: {
    display: "flex",
    alignItems: "center",
    gap: "15px",
    padding: "20px",
    borderRadius: "17px",
    background: "#123b25",
    color: "#ffffff",
    marginBottom: "15px",
    boxShadow: "0 8px 22px rgba(10,70,40,0.14)",
  },

  positionIcon: {
    fontSize: "35px",
  },

  label: {
    margin: 0,
    color: "#f4c84d",
    fontSize: "10px",
    fontWeight: "800",
  },

  activeTag: {
    display: "inline-block",
    marginTop: "5px",
    fontSize: "10px",
    fontWeight: "700",
  },

  workspaceCard: {
    border: "1px solid",
    borderRadius: "17px",
    padding: "19px",
    marginBottom: "15px",
    transition: "background 0.3s ease, color 0.3s ease",
  },

  description: {
    fontSize: "13px",
    lineHeight: 1.6,
  },

  dutyRow: {
    display: "flex",
    gap: "10px",
    alignItems: "center",
    padding: "11px 0",
    borderTop: "1px solid",
    fontSize: "13px",
  },

  check: {
    fontWeight: "900",
  },

  securityNotice: {
    padding: "15px",
    borderRadius: "13px",
    border: "1px solid",
    fontSize: "12px",
    lineHeight: 1.6,
    marginBottom: "15px",
  },

  ledgerSection: {
    border: "1px solid",
    borderRadius: "17px",
    padding: "16px",
    marginBottom: "15px",
  },

  ledgerHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "10px",
    flexWrap: "wrap",
  },

  refreshButton: {
    background: "#176b3a",
    color: "#ffffff",
    border: "none",
    padding: "10px 13px",
    borderRadius: "9px",
    fontWeight: "700",
    cursor: "pointer",
  },

  reviewStats: {
    display: "grid",
    gridTemplateColumns: "repeat(3, 1fr)",
    gap: "8px",
    marginTop: "15px",
  },

  reviewStat: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    padding: "12px 7px",
    background: "#eaf3eb",
    color: "#173522",
    borderRadius: "10px",
    textAlign: "center",
    fontSize: "11px",
  },

  ocrWarning: {
    border: "1px solid",
    borderRadius: "11px",
    padding: "12px",
    marginTop: "15px",
    fontSize: "11px",
    lineHeight: 1.6,
  },

  receiptCard: {
    border: "1px solid",
    borderRadius: "13px",
    padding: "13px",
    marginTop: "14px",
    fontSize: "12px",
    overflowWrap: "anywhere",
  },

  receiptPreview: {
    width: "100%",
    margin: "12px 0",
    borderRadius: "10px",
    overflow: "hidden",
    background: "#e9eee9",
    textAlign: "center",
  },

  receiptImage: {
    width: "100%",
    maxHeight: "480px",
    objectFit: "contain",
    display: "block",
  },

  receiptFrame: {
    width: "100%",
    height: "420px",
    border: "none",
    background: "#ffffff",
  },

  extractedGrid: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "12px",
    marginTop: "12px",
  },

  fieldLabel: {
    display: "block",
    color: "#718278",
    fontSize: "10px",
    marginBottom: "5px",
  },

  manualWarning: {
    background: "#fff6df",
    color: "#594719",
    border: "1px solid #ead69b",
    padding: "11px",
    borderRadius: "10px",
    marginTop: "14px",
    fontSize: "11px",
  },

  ocrError: {
    color: "#b42318",
    fontSize: "11px",
    overflowWrap: "anywhere",
  },

  duplicateWarning: {
    background: "#fff0f0",
    color: "#9b2020",
    border: "1px solid #e4a4a4",
    borderRadius: "10px",
    padding: "12px",
    marginTop: "12px",
    fontSize: "11px",
    lineHeight: 1.6,
  },

  recordDetails: {
    marginTop: "10px",
  },

  approvalPanel: {
    background: "#edf5ee",
    color: "#173522",
    border: "1px solid #b9d3bf",
    borderRadius: "12px",
    padding: "13px",
    marginTop: "15px",
  },

  formHint: {
    color: "#53665a",
    fontSize: "11px",
    lineHeight: 1.6,
  },

  inputLabel: {
    display: "block",
    fontSize: "11px",
    fontWeight: "700",
    marginTop: "12px",
    marginBottom: "6px",
  },

  reviewInput: {
    width: "100%",
    boxSizing: "border-box",
    padding: "12px",
    border: "1px solid #b9cbbd",
    borderRadius: "8px",
    fontSize: "14px",
    background: "#ffffff",
    color: "#173522",
  },

  reviewTextarea: {
    width: "100%",
    boxSizing: "border-box",
    padding: "12px",
    border: "1px solid #b9cbbd",
    borderRadius: "8px",
    fontSize: "13px",
    fontFamily: "Arial, sans-serif",
    background: "#ffffff",
    color: "#173522",
    resize: "vertical",
  },

  reviewButtons: {
    display: "grid",
    gridTemplateColumns: "1fr",
    gap: "9px",
    marginTop: "14px",
  },

  approveButton: {
    width: "100%",
    padding: "13px",
    border: "none",
    borderRadius: "9px",
    background: "#16834a",
    color: "#ffffff",
    fontWeight: "800",
    cursor: "pointer",
  },

  rejectButton: {
    width: "100%",
    padding: "13px",
    border: "none",
    borderRadius: "9px",
    background: "#c62828",
    color: "#ffffff",
    fontWeight: "800",
    cursor: "pointer",
  },

  blockedApproval: {
    background: "#fff0f0",
    color: "#9b2020",
    border: "1px solid #e4a4a4",
    padding: "12px",
    borderRadius: "9px",
    fontSize: "11px",
    lineHeight: 1.6,
  },

  reviewMessage: {
    marginTop: "12px",
    padding: "10px",
    background: "#ffffff",
    border: "1px solid #b9cbbd",
    borderRadius: "8px",
    fontSize: "11px",
    lineHeight: 1.5,
    overflowWrap: "anywhere",
  },

  messageText: {
    color: "#68766d",
    fontSize: "11px",
    lineHeight: 1.5,
  },

  reviewHistory: {
    background: "#e8f3eb",
    color: "#173522",
    border: "1px solid #b9d3bf",
    borderRadius: "10px",
    padding: "12px",
    marginTop: "14px",
    fontSize: "11px",
    lineHeight: 1.6,
  },

  ledgerStats: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "10px",
    marginTop: "15px",
  },

  statCard: {
    display: "flex",
    flexDirection: "column",
    gap: "7px",
    padding: "13px",
    border: "1px solid",
    borderRadius: "11px",
    fontSize: "11px",
  },

  ledgerRecord: {
    border: "1px solid",
    borderRadius: "12px",
    padding: "13px",
    marginTop: "12px",
    fontSize: "12px",
    overflowWrap: "anywhere",
  },

  recordTop: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "8px",
    flexWrap: "wrap",
  },

  recordAmount: {
    fontSize: "19px",
    margin: "12px 0 8px",
    color: "#176b3a",
  },

  statusTag: {
    color: "#ffffff",
    fontSize: "10px",
    padding: "5px 9px",
    borderRadius: "20px",
    fontWeight: "700",
    textTransform: "capitalize",
  },

  ledgerError: {
    background: "#fff0f0",
    color: "#9b2020",
    padding: "13px",
    borderRadius: "10px",
    marginTop: "15px",
    fontSize: "12px",
    overflowWrap: "anywhere",
  },

  retryButton: {
    background: "#176b3a",
    color: "#ffffff",
    border: "none",
    padding: "9px 13px",
    borderRadius: "8px",
    cursor: "pointer",
  },

  futureCard: {
    padding: "18px",
    border: "1px dashed",
    borderRadius: "15px",
    marginBottom: "18px",
  },

  primaryButton: {
    width: "100%",
    padding: "13px",
    border: "none",
    borderRadius: "11px",
    background: "#176b3a",
    color: "#ffffff",
    fontWeight: "800",
    cursor: "pointer",
    marginTop: "8px",
  },

  secondaryButton: {
    padding: "12px 18px",
    marginTop: "10px",
    border: "1px solid",
    borderRadius: "10px",
    cursor: "pointer",
  },

  footer: {
    textAlign: "center",
    fontSize: "10px",
    lineHeight: 1.6,
    marginTop: "22px",
  },
};