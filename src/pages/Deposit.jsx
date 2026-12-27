import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";

const BANK_DETAILS = {
  bank: "Wema Bank",
  accountName: "BASIRU BASIRAT DASOLA",
  accountNumber: "0243970500",
};

function Deposit() {
  const navigate = useNavigate();

  const [amount, setAmount] = useState("");
  const [senderName, setSenderName] = useState("");
  const [transferReference, setTransferReference] = useState("");
  const [receipt, setReceipt] = useState(null);

  const [loading, setLoading] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [deposits, setDeposits] = useState([]);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [message, setMessage] = useState("");

  useEffect(() => {
    loadDeposits();
  }, []);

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
          "id, receipt_amount, credited_amount, sender_name, transfer_reference, status, review_note, created_at, review_deadline"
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

  const handleReceiptChange = (event) => {
    const selectedFile = event.target.files?.[0];

    if (!selectedFile) {
      setReceipt(null);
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
  };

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
      alert("Please enter the sender's name.");
      return;
    }

    if (!cleanReference) {
      alert("Please enter the transfer reference.");
      return;
    }

    if (!receipt) {
      alert("Please upload your transfer receipt.");
      return;
    }

    setLoading(true);

    let uploadedPath = null;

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

        alert(
          submitError.message ||
            "Your deposit could not be submitted. Please try again."
        );

        return;
      }

      if (!depositId) {
        alert("The deposit submission could not be confirmed. Please contact the administrator.");
        return;
      }

      setAmount("");
      setSenderName("");
      setTransferReference("");
      setReceipt(null);
      setFileInputKey((previous) => previous + 1);

      setMessage(
        "Your deposit receipt has been submitted successfully. It is awaiting Treasurer verification."
      );

      await loadDeposits();
    } catch (error) {
      console.error("DEPOSIT ERROR:", error);

      alert(
        "Something went wrong while submitting your deposit. Please check your deposit history before trying again."
      );
    } finally {
      setLoading(false);
    }
  };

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
          account, then submit your receipt for verification.
        </p>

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
            Make your transfer to this account only. Keep your transfer
            receipt until your deposit has been verified.
          </p>
        </div>

        <form style={styles.card} onSubmit={handleSubmit}>
          <h2 style={styles.cardHeading}>Submit Transfer Receipt</h2>

          <label style={styles.label}>Amount Transferred (₦)</label>

          <input
            type="number"
            min="0.01"
            step="0.01"
            placeholder="Enter amount"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            style={styles.input}
            required
            disabled={loading}
          />

          <label style={styles.label}>Sender's Account Name</label>

          <input
            type="text"
            placeholder="Name shown on bank transfer"
            value={senderName}
            onChange={(event) => setSenderName(event.target.value)}
            style={styles.input}
            required
            disabled={loading}
          />

          <label style={styles.label}>Transfer Reference</label>

          <input
            type="text"
            placeholder="Enter bank transfer reference"
            value={transferReference}
            onChange={(event) =>
              setTransferReference(event.target.value)
            }
            style={styles.input}
            required
            disabled={loading}
          />

          <label style={styles.label}>Upload Transfer Receipt</label>

          <input
            key={fileInputKey}
            type="file"
            accept=".jpg,.jpeg,.png,.pdf"
            onChange={handleReceiptChange}
            style={styles.fileInput}
            required
            disabled={loading}
          />

          {receipt && (
            <p style={styles.fileName}>
              Selected: {receipt.name}
            </p>
          )}

          <p style={styles.smallText}>
            Accepted formats: JPG, PNG and PDF. Maximum size: 5 MB.
          </p>

          {message && (
            <div style={styles.message}>
              {message}
            </div>
          )}

          <button
            type="submit"
            style={{
              ...styles.button,
              opacity: loading ? 0.6 : 1,
            }}
            disabled={loading}
          >
            {loading ? "SUBMITTING RECEIPT..." : "SUBMIT DEPOSIT"}
          </button>
        </form>

        <div style={styles.historySection}>
          <h2 style={styles.sectionHeading}>My Deposit History</h2>

          {historyLoading ? (
            <p style={styles.text}>Loading deposit history...</p>
          ) : deposits.length === 0 ? (
            <p style={styles.text}>You have not submitted any deposits yet.</p>
          ) : (
            deposits.map((deposit) => (
              <div key={deposit.id} style={styles.historyCard}>
                <div style={styles.historyTop}>
                  <strong>{formatMoney(deposit.receipt_amount)}</strong>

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

                {deposit.review_note && (
                  <p style={styles.reviewNote}>
                    Treasurer's note: {deposit.review_note}
                  </p>
                )}

                {deposit.review_deadline && deposit.status === "pending" && (
                  <p style={styles.smallText}>
                    Review deadline: {formatDate(deposit.review_deadline)}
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