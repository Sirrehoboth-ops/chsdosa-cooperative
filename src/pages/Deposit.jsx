import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { createWorker } from "tesseract.js";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { supabase } from "../lib/supabase";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

const BANK_DETAILS = {
  bank: "Wema Bank",
  accountName: "BASIRU BASIRAT DASOLA",
  accountNumber: "0243970500",
};

// ------------------------------------------
// RECEIPT PROCESSING
// ------------------------------------------

async function prepareReceiptForOCR(file) {
  if (file.type.startsWith("image/")) {
    return URL.createObjectURL(file);
  }

  if (file.type === "application/pdf") {
    const buffer = await file.arrayBuffer();

    const pdf = await pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
    }).promise;

    if (!pdf.numPages) {
      throw new Error("The PDF contains no readable pages.");
    }

    // First page is scanned. Multi-page scanning can be added later.
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 2 });

    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");

    if (!context) {
      throw new Error("Unable to prepare receipt for scanning.");
    }

    canvas.width = viewport.width;
    canvas.height = viewport.height;

    await page.render({
      canvasContext: context,
      viewport,
    }).promise;

    return canvas.toDataURL("image/png");
  }

  throw new Error("Unsupported receipt format.");
}

function extractReceiptFields(text) {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const findValue = (patterns) => {
    for (const line of lines) {
      for (const pattern of patterns) {
        const match = line.match(pattern);

        if (match?.[1]?.trim()) {
          return match[1].trim();
        }
      }
    }

    return "";
  };

  const senderName = findValue([
    /(?:sender(?:'s)?\s*name|sender|depositor(?:'s)?\s*name|from\s*name|debit(?:ed)?\s*account\s*name)\s*[:\-]?\s*(.+)/i,
    /(?:account\s*name)\s*[:\-]?\s*(.+)/i,
  ]);

  const amountText = findValue([
    /(?:amount\s*transferred|transfer\s*amount|transaction\s*amount|amount)\s*[:\-]?\s*(?:NGN|₦|N)?\s*([\d,]+(?:\.\d{1,2})?)/i,
  ]);

  const reference = findValue([
    /(?:transaction\s*reference|transfer\s*reference|reference\s*(?:number|no\.?|id)?|session\s*id|session\s*reference|transaction\s*id)\s*[:\-]?\s*([A-Z0-9\-\/]+)/i,
  ]);

  return {
    sender_name: senderName,
    amount: amountText ? amountText.replace(/,/g, "") : "",
    transaction_reference: reference,
    raw_text: text,
  };
}

function normalizeReference(value) {
  return String(value || "")
    .trim()
    .replace(/\s+/g, "")
    .toUpperCase();
}

// ------------------------------------------
// MAIN COMPONENT
// ------------------------------------------

function Deposit() {
  const navigate = useNavigate();

  const [amount, setAmount] = useState("");
  const [senderName, setSenderName] = useState("");
  const [transferReference, setTransferReference] = useState("");
  const [receipt, setReceipt] = useState(null);

  const [loading, setLoading] = useState(false);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrMessage, setOcrMessage] = useState("");
  const [ocrFields, setOcrFields] = useState(null);
  const [ocrConfidence, setOcrConfidence] = useState(null);

  const [historyLoading, setHistoryLoading] = useState(true);
  const [deposits, setDeposits] = useState([]);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [message, setMessage] = useState("");

  useEffect(() => {
    loadDeposits();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ------------------------------------------
  // LOAD DEPOSIT HISTORY
  // ------------------------------------------

  const loadDeposits = async () => {
    setHistoryLoading(true);

    try {
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        navigate("/login");
        return;
      }

      const { data, error } = await supabase
        .from("deposit_requests")
        .select(
          "id, receipt_amount, credited_amount, sender_name, transfer_reference, status, review_note, created_at, review_deadline, duplicate_reference_detected"
        )
        .eq("member_id", user.id)
        .order("created_at", { ascending: false });

      if (error) {
        console.error("DEPOSIT HISTORY ERROR:", error);
        setMessage("Unable to load deposit history. Please refresh.");
        return;
      }

      setDeposits(data || []);
    } catch (error) {
      console.error("LOAD DEPOSITS ERROR:", error);
      setMessage("Something went wrong while loading your deposits.");
    } finally {
      setHistoryLoading(false);
    }
  };

  // ------------------------------------------
  // OCR RECEIPT READER
  // ------------------------------------------

  const handleReceiptChange = async (event) => {
    const selectedFile = event.target.files?.[0];

    setMessage("");

    if (!selectedFile) {
      setReceipt(null);
      setOcrFields(null);
      return;
    }

    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "application/pdf",
    ];

    if (!allowedTypes.includes(selectedFile.type)) {
      alert("Please upload a JPG, PNG, or PDF receipt.");
      event.target.value = "";
      setReceipt(null);
      return;
    }

    if (selectedFile.size > 5 * 1024 * 1024) {
      alert("Receipt file must not be larger than 5 MB.");
      event.target.value = "";
      setReceipt(null);
      return;
    }

    setReceipt(selectedFile);
    setOcrLoading(true);
    setOcrMessage("Preparing your receipt for automatic reading...");
    setOcrFields(null);
    setOcrConfidence(null);

    let imageSource = null;
    let worker = null;

    try {
      imageSource = await prepareReceiptForOCR(selectedFile);

      setOcrMessage("Reading your bank receipt. Please wait...");

      worker = await createWorker("eng");

      const result = await worker.recognize(imageSource);

      const extracted = extractReceiptFields(
        result.data.text || ""
      );

      const confidence = Number(result.data.confidence || 0);

      setOcrFields(extracted);
      setOcrConfidence(confidence);

      // Automatically populate the form from the receipt.
      if (extracted.sender_name) {
        setSenderName(extracted.sender_name);
      }

      if (extracted.amount) {
        const parsedAmount = Number(extracted.amount);

        if (Number.isFinite(parsedAmount) && parsedAmount > 0) {
          setAmount(String(parsedAmount));
        }
      }

      if (extracted.transaction_reference) {
        setTransferReference(
          extracted.transaction_reference
        );
      }

      const allFieldsFound =
        Boolean(extracted.sender_name) &&
        Boolean(extracted.amount) &&
        Boolean(extracted.transaction_reference);

      if (allFieldsFound && confidence >= 50) {
        setOcrMessage(
          "Receipt scanned successfully. Please verify the extracted information before submitting."
        );
      } else {
        setOcrMessage(
          "Some receipt information could not be read reliably. Please inspect the receipt and complete any missing fields."
        );
      }
    } catch (error) {
      console.error("RECEIPT OCR ERROR:", error);

      setOcrMessage(
        "Automatic receipt reading failed. You can enter the missing information manually."
      );
    } finally {
      if (worker) {
        await worker.terminate().catch((error) => {
          console.error("OCR WORKER TERMINATION ERROR:", error);
        });
      }

      if (imageSource?.startsWith("blob:")) {
        URL.revokeObjectURL(imageSource);
      }

      setOcrLoading(false);
    }
  };

  // ------------------------------------------
  // SUBMIT DEPOSIT
  // ------------------------------------------

  const handleSubmit = async (event) => {
    event.preventDefault();
    setMessage("");

    const depositAmount = Number(amount);
    const cleanSenderName = senderName.trim();
    const cleanReference = transferReference.trim();

    if (!Number.isFinite(depositAmount) || depositAmount <= 0) {
      alert("Please enter a valid deposit amount.");
      return;
    }

    if (!cleanSenderName) {
      alert("Sender name could not be confirmed. Please check the receipt.");
      return;
    }

    if (!cleanReference) {
      alert("Transfer reference could not be confirmed. Please check the receipt.");
      return;
    }

    if (!receipt) {
      alert("Please upload your transfer receipt.");
      return;
    }

    if (ocrLoading) {
      alert("Please wait for receipt scanning to finish.");
      return;
    }

    setLoading(true);

    let uploadedPath = null;
    let submissionSucceeded = false;

    try {
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        alert("Your session has expired. Please login again.");
        navigate("/login");
        return;
      }

      const extension = receipt.name.split(".").pop()?.toLowerCase();

      const safeExtension =
        extension === "pdf" ? "pdf" :
        extension === "png" ? "png" : "jpg";

      const uniqueFileName =
        `${Date.now()}-${Math.random().toString(36).slice(2)}.${safeExtension}`;

      uploadedPath = `${user.id}/${uniqueFileName}`;

      const { error: uploadError } = await supabase.storage
        .from("deposit-receipts")
        .upload(uploadedPath, receipt, {
          cacheControl: "3600",
          upsert: false,
          contentType: receipt.type,
        });

      if (uploadError) {
        console.error("RECEIPT UPLOAD ERROR:", uploadError);
        alert(uploadError.message || "Unable to upload your receipt.");
        return;
      }

      const { data: depositId, error: submitError } = await supabase.rpc(
        "submit_wema_deposit",
        {
          p_receipt_amount: depositAmount,
          p_sender_name: cleanSenderName,
          p_transfer_reference: cleanReference,
          p_receipt_path: uploadedPath,
        }
      );

      if (submitError) {
        console.error("DEPOSIT SUBMISSION ERROR:", submitError);

        if (
          submitError.message?.includes(
            "DUPLICATE_TRANSFER_REFERENCE"
          )
        ) {
          alert(
            "This transfer reference has already been submitted. Your deposit was not processed."
          );
        } else {
          alert(
            submitError.message ||
              "Your deposit could not be submitted. Please try again."
          );
        }

        return;
      }

      if (!depositId) {
        alert(
          "The deposit submission could not be confirmed. Please contact the administrator."
        );
        return;
      }

      submissionSucceeded = true;

      setAmount("");
      setSenderName("");
      setTransferReference("");
      setReceipt(null);
      setOcrFields(null);
      setOcrConfidence(null);
      setOcrMessage("");
      setFileInputKey((previous) => previous + 1);

      setMessage(
        "Your receipt has been submitted successfully. It is awaiting Treasurer verification."
      );

      await loadDeposits();
    } catch (error) {
      console.error("DEPOSIT ERROR:", error);

      alert(
        "Something went wrong while submitting your deposit. Please check your deposit history before trying again."
      );
    } finally {
      // Remove an uploaded file if the database rejected submission.
      if (uploadedPath && !submissionSucceeded) {
        const { error: removeError } = await supabase.storage
          .from("deposit-receipts")
          .remove([uploadedPath]);

        if (removeError) {
          console.error(
            "FAILED TO REMOVE UNLINKED RECEIPT:",
            removeError
          );
        }
      }

      setLoading(false);
    }
  };

  // ------------------------------------------
  // FORMATTING
  // ------------------------------------------

  const formatMoney = (value) =>
    `₦${Number(value || 0).toLocaleString("en-NG", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const formatDate = (value) => {
    if (!value) return "Not available";

    return new Date(value).toLocaleString("en-NG", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  };

  const statusStyle = (status) => {
    if (status === "successful") {
      return {
        background: "#e5f7eb",
        color: "#16743a",
      };
    }

    if (status === "failed") {
      return {
        background: "#fdeaea",
        color: "#b42318",
      };
    }

    return {
      background: "#fff4d6",
      color: "#946200",
    };
  };

  // ------------------------------------------
  // USER INTERFACE
  // ------------------------------------------

  return (
    <div style={styles.page}>
      <div style={styles.container}>

        <button
          style={styles.back}
          onClick={() => navigate("/dashboard")}
        >
          ← Back to Dashboard
        </button>

        <h1 style={styles.heading}>Make a Deposit</h1>

        <p style={styles.text}>
          Transfer money to the official CHSDOSA Cooperative bank
          account, upload your receipt and allow the system to
          automatically read your transaction information.
        </p>

        {/* BANK DETAILS */}

        <div style={styles.bankCard}>
          <h2 style={styles.bankHeading}>Official Bank Details</h2>

          <p style={styles.bankLabel}>Bank</p>
          <p style={styles.bankValue}>{BANK_DETAILS.bank}</p>

          <p style={styles.bankLabel}>Account Name</p>
          <p style={styles.bankValue}>{BANK_DETAILS.accountName}</p>

          <p style={styles.bankLabel}>Account Number</p>

          <div style={styles.accountNumberRow}>
            <strong style={styles.accountNumber}>
              {BANK_DETAILS.accountNumber}
            </strong>

            <button
              type="button"
              style={styles.copyButton}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(
                    BANK_DETAILS.accountNumber
                  );
                  alert("Account number copied.");
                } catch {
                  alert("Please copy the account number manually.");
                }
              }}
            >
              Copy
            </button>
          </div>

          <p style={styles.warning}>
            Make your transfer to this account only. Keep your
            transfer receipt until your deposit has been verified.
          </p>
        </div>

        {/* DEPOSIT FORM */}

        <form style={styles.card} onSubmit={handleSubmit}>
          <h2 style={styles.cardHeading}>
            Submit Transfer Receipt
          </h2>

          <div style={styles.ocrNotice}>
            <strong>Automatic Receipt Reading</strong>
            <p>
              Upload your bank receipt. The system will automatically
              extract your sender name, transferred amount and
              transaction reference.
            </p>
          </div>

          <label style={styles.label}>
            Upload Transfer Receipt
          </label>

          <input
            key={fileInputKey}
            type="file"
            accept=".jpg,.jpeg,.png,.pdf"
            onChange={handleReceiptChange}
            style={styles.fileInput}
            required
            disabled={loading || ocrLoading}
          />

          {receipt && (
            <p style={styles.fileName}>
              Selected: {receipt.name}
            </p>
          )}

          <p style={styles.smallText}>
            Accepted formats: JPG, PNG and PDF. Maximum size: 5 MB.
            For PDF receipts, the first page is scanned.
          </p>

          {ocrLoading && (
            <div style={styles.message}>
              <span style={styles.spinner}>⏳</span>
              Reading your bank receipt. Please wait...
            </div>
          )}

          {ocrMessage && !ocrLoading && (
            <div style={styles.message}>
              {ocrMessage}
            </div>
          )}

          {ocrFields && (
            <div style={styles.ocrResult}>
              <h3 style={styles.ocrHeading}>
                Receipt Reading Results
              </h3>

              <p style={styles.ocrLine}>
                <strong>Sender:</strong>{" "}
                {ocrFields.sender_name || "Not detected"}
              </p>

              <p style={styles.ocrLine}>
                <strong>Amount:</strong>{" "}
                {ocrFields.amount
                  ? formatMoney(ocrFields.amount)
                  : "Not detected"}
              </p>

              <p style={styles.ocrLine}>
                <strong>Reference:</strong>{" "}
                {ocrFields.transaction_reference || "Not detected"}
              </p>

              <p style={styles.ocrLine}>
                <strong>OCR Confidence:</strong>{" "}
                {ocrConfidence !== null
                  ? `${ocrConfidence.toFixed(1)}%`
                  : "Unavailable"}
              </p>

              <p style={styles.ocrHelp}>
                Check the extracted information against your original
                bank receipt. You can correct any mistakes below.
              </p>
            </div>
          )}

          <label style={styles.label}>
            Amount Transferred (₦)
          </label>

          <input
            type="number"
            min="0.01"
            step="0.01"
            placeholder="Automatically read from receipt"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            style={styles.input}
            required
            disabled={loading}
          />

          <label style={styles.label}>
            Sender's Account Name
          </label>

          <input
            type="text"
            placeholder="Automatically read from receipt"
            value={senderName}
            onChange={(event) => setSenderName(event.target.value)}
            style={styles.input}
            required
            disabled={loading}
          />

          <label style={styles.label}>
            Transfer Reference
          </label>

          <input
            type="text"
            placeholder="Automatically read from receipt"
            value={transferReference}
            onChange={(event) =>
              setTransferReference(event.target.value)
            }
            style={styles.input}
            required
            disabled={loading}
          />

          {message && (
            <div style={styles.message}>
              {message}
            </div>
          )}

          <button
            type="submit"
            style={{
              ...styles.button,
              opacity: loading || ocrLoading ? 0.6 : 1,
            }}
            disabled={loading || ocrLoading}
          >
            {ocrLoading
              ? "READING RECEIPT..."
              : loading
                ? "SUBMITTING RECEIPT..."
                : "SUBMIT DEPOSIT"}
          </button>
        </form>

        {/* DEPOSIT HISTORY */}

        <div style={styles.historySection}>
          <h2 style={styles.sectionHeading}>
            My Deposit History
          </h2>

          {historyLoading ? (
            <p style={styles.text}>
              Loading deposit history...
            </p>
          ) : deposits.length === 0 ? (
            <p style={styles.text}>
              You have not submitted any deposits yet.
            </p>
          ) : (
            deposits.map((deposit) => (
              <div key={deposit.id} style={styles.historyCard}>
                <div style={styles.historyTop}>
                  <strong>
                    {formatMoney(deposit.receipt_amount)}
                  </strong>

                  <span
                    style={{
                      ...styles.status,
                      ...statusStyle(deposit.status),
                    }}
                  >
                    {deposit.status.toUpperCase()}
                  </span>
                </div>

                <p style={styles.historyText}>
                  Reference: {deposit.transfer_reference}
                </p>

                <p style={styles.historyText}>
                  Sender: {deposit.sender_name}
                </p>

                <p style={styles.historyText}>
                  Submitted: {formatDate(deposit.created_at)}
                </p>

                {deposit.status === "successful" && (
                  <p style={styles.historyText}>
                    Amount credited:{" "}
                    <strong>
                      {formatMoney(deposit.credited_amount)}
                    </strong>
                  </p>
                )}

                {deposit.status === "pending" && (
                  <p style={styles.historyText}>
                    Awaiting Treasurer verification.
                  </p>
                )}

                {deposit.duplicate_reference_detected && (
                  <p style={styles.duplicateWarning}>
                    This deposit has been flagged for duplicate
                    transaction-reference investigation.
                  </p>
                )}

                {deposit.status === "failed" && (
                  <p style={styles.historyText}>
                    This deposit was not credited.
                  </p>
                )}

                {deposit.review_note && (
                  <p style={styles.reviewNote}>
                    Review note: {deposit.review_note}
                  </p>
                )}

                {deposit.review_deadline &&
                  deposit.status === "pending" && (
                    <p style={styles.smallText}>
                      Review deadline:{" "}
                      {formatDate(deposit.review_deadline)}
                    </p>
                  )}
              </div>
            ))
          )}

          <button
            type="button"
            style={styles.refreshButton}
            onClick={loadDeposits}
            disabled={historyLoading}
          >
            Refresh Deposit History
          </button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------
// STYLES
// ------------------------------------------

const styles = {
  page: {
    minHeight: "100vh",
    background: "var(--app-bg)",
    color: "var(--text)",
    padding: "20px",
    boxSizing: "border-box",
    transition: "background 0.3s ease, color 0.3s ease",
  },

  container: {
    width: "100%",
    maxWidth: "520px",
    margin: "auto",
  },

  back: {
    border: "none",
    background: "transparent",
    color: "var(--primary)",
    fontSize: "16px",
    cursor: "pointer",
    marginBottom: "20px",
    padding: "8px 0",
  },

  heading: {
    color: "var(--heading)",
    marginBottom: "8px",
  },

  text: {
    color: "var(--muted)",
    lineHeight: "1.6",
    fontSize: "14px",
  },

  bankCard: {
    background: "#172d4d",
    color: "white",
    padding: "22px",
    borderRadius: "16px",
    marginTop: "22px",
    marginBottom: "20px",
  },

  bankHeading: {
    marginTop: "0",
    marginBottom: "18px",
    color: "white",
    fontSize: "19px",
  },

  bankLabel: {
    color: "#cbd5e1",
    fontSize: "12px",
    marginBottom: "4px",
  },

  bankValue: {
    fontSize: "16px",
    fontWeight: "bold",
    marginTop: "0",
    marginBottom: "16px",
    overflowWrap: "anywhere",
  },

  accountNumberRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "10px",
  },

  accountNumber: {
    fontSize: "24px",
    letterSpacing: "1px",
  },

  copyButton: {
    padding: "9px 14px",
    border: "none",
    borderRadius: "8px",
    background: "white",
    color: "#172d4d",
    fontWeight: "bold",
    cursor: "pointer",
  },

  warning: {
    color: "#fcd98b",
    fontSize: "12px",
    lineHeight: "1.6",
    marginTop: "20px",
    marginBottom: "0",
  },

  card: {
    background: "var(--surface)",
    color: "var(--text)",
    border: "1px solid var(--border)",
    padding: "22px",
    borderRadius: "16px",
    marginTop: "20px",
    boxSizing: "border-box",
    boxShadow: "var(--shadow)",
  },

  cardHeading: {
    marginTop: "0",
    marginBottom: "18px",
    color: "var(--heading)",
    fontSize: "19px",
  },

  sectionHeading: {
    color: "var(--heading)",
    fontSize: "19px",
  },

  ocrNotice: {
    background: "var(--surface-soft)",
    border: "1px solid var(--border)",
    borderRadius: "9px",
    padding: "13px",
    fontSize: "13px",
    lineHeight: "1.6",
    color: "var(--text)",
  },

  ocrHeading: {
    color: "var(--heading)",
    fontSize: "16px",
    marginTop: "0",
  },

  ocrResult: {
    background: "var(--surface-soft)",
    border: "1px solid var(--border)",
    borderRadius: "10px",
    padding: "14px",
    marginTop: "14px",
  },

  ocrLine: {
    fontSize: "13px",
    lineHeight: "1.5",
    overflowWrap: "anywhere",
    color: "var(--text)",
  },

  ocrHelp: {
    fontSize: "12px",
    lineHeight: "1.6",
    color: "var(--muted)",
  },

  label: {
    display: "block",
    marginTop: "16px",
    marginBottom: "8px",
    fontWeight: "bold",
    fontSize: "14px",
    color: "var(--text)",
  },

  input: {
    width: "100%",
    padding: "13px",
    border: "1px solid var(--border)",
    borderRadius: "9px",
    fontSize: "16px",
    boxSizing: "border-box",
    outline: "none",
    background: "var(--input-bg)",
    color: "var(--text)",
  },

  fileInput: {
    width: "100%",
    padding: "10px",
    border: "1px dashed var(--border)",
    borderRadius: "9px",
    boxSizing: "border-box",
    background: "var(--surface-soft)",
    color: "var(--text)",
  },

  fileName: {
    color: "var(--primary)",
    fontSize: "13px",
    overflowWrap: "anywhere",
  },

  smallText: {
    color: "var(--muted)",
    fontSize: "12px",
    lineHeight: "1.5",
  },

  message: {
    background: "var(--surface-soft)",
    color: "var(--primary)",
    border: "1px solid var(--border)",
    padding: "12px",
    borderRadius: "8px",
    fontSize: "13px",
    lineHeight: "1.5",
    marginTop: "16px",
  },

  spinner: {
    marginRight: "7px",
  },

  duplicateWarning: {
    background: "#fdeaea",
    color: "#b42318",
    padding: "10px",
    borderRadius: "7px",
    fontSize: "12px",
    lineHeight: "1.5",
  },

  button: {
    width: "100%",
    marginTop: "22px",
    padding: "15px",
    border: "none",
    borderRadius: "10px",
    background: "var(--primary)",
    color: "#ffffff",
    fontSize: "15px",
    fontWeight: "bold",
    cursor: "pointer",
  },

  historySection: {
    marginTop: "30px",
    marginBottom: "30px",
  },

  historyCard: {
    background: "var(--surface)",
    color: "var(--text)",
    border: "1px solid var(--border)",
    padding: "16px",
    borderRadius: "12px",
    marginBottom: "12px",
    overflowWrap: "anywhere",
    boxShadow: "var(--shadow)",
  },

  historyTop: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "10px",
    marginBottom: "12px",
  },

  status: {
    padding: "6px 9px",
    borderRadius: "20px",
    fontSize: "10px",
    fontWeight: "bold",
  },

  historyText: {
    color: "var(--muted)",
    fontSize: "13px",
    lineHeight: "1.5",
    margin: "7px 0",
  },

  reviewNote: {
    background: "var(--surface-soft)",
    padding: "10px",
    borderRadius: "7px",
    fontSize: "13px",
    color: "var(--text)",
  },

  refreshButton: {
    width: "100%",
    padding: "12px",
    border: "1px solid var(--primary)",
    borderRadius: "9px",
    background: "transparent",
    color: "var(--primary)",
    fontWeight: "bold",
    cursor: "pointer",
  },
};

export default Deposit;