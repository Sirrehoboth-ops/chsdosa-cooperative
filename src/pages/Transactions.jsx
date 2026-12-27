import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";

function Transactions() {
  const navigate = useNavigate();

  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedTransaction, setSelectedTransaction] = useState(null);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    loadTransactions();
  }, []);

  const loadTransactions = async () => {
    setLoading(true);
    setLoadError("");

    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError || !user) {
        navigate("/login");
        return;
      }

      // Load all recorded cooperative transactions.
      const {
        data: transactionData,
        error: transactionError,
      } = await supabase
        .from("transactions")
        .select("*")
        .eq("member_id", user.id)
        .order("created_at", { ascending: false });

      if (transactionError) {
        console.error("TRANSACTIONS ERROR:", transactionError);
        setLoadError("Unable to load your transaction history.");
        return;
      }

      // Load the member's Wema deposit requests.
      const {
        data: depositData,
        error: depositError,
      } = await supabase
        .from("deposit_requests")
        .select("*")
        .eq("member_id", user.id)
        .order("created_at", { ascending: false });

      if (depositError) {
        console.error("DEPOSIT HISTORY ERROR:", depositError);
        setLoadError(
          "Your transaction history loaded, but deposit sender details could not be retrieved."
        );
      }

      const allTransactions = transactionData || [];
      const allDeposits = depositData || [];

      // Use deposit_requests as the main source for Wema deposits.
      // This prevents duplicate deposit entries in the history.
      const otherTransactions = allTransactions.filter(
        (transaction) =>
          !String(transaction.type || "")
            .toLowerCase()
            .includes("deposit")
      );

      // Convert deposit requests into receipt-friendly records.
      const depositTransactions = allDeposits.map((deposit) => ({
        id: `deposit-${deposit.id}`,
        original_id: deposit.id,
        member_id: deposit.member_id,
        type: "deposit",
        description: "Wema Bank deposit",
        amount: deposit.receipt_amount,
        credited_amount: deposit.credited_amount,
        sender_name: deposit.sender_name,
        reference: deposit.transfer_reference,
        status: deposit.status,
        review_note: deposit.review_note,
        created_at: deposit.created_at,
        record_source: "deposit_requests",
      }));

      const combinedTransactions = [
        ...otherTransactions.map((transaction) => ({
          ...transaction,
          record_source: "transactions",
        })),
        ...depositTransactions,
      ];

      combinedTransactions.sort(
        (a, b) =>
          new Date(b.created_at || 0).getTime() -
          new Date(a.created_at || 0).getTime()
      );

      setTransactions(combinedTransactions);
    } catch (error) {
      console.error("LOAD TRANSACTIONS ERROR:", error);
      setLoadError("Something went wrong while loading your records.");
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

  const formatType = (type) => {
    if (!type) return "Cooperative Transaction";

    return String(type)
      .replace(/[_-]/g, " ")
      .replace(/\b\w/g, (letter) => letter.toUpperCase());
  };

  const getStatus = (status) =>
    String(status || "pending").toLowerCase();

  const getStatusStyle = (status) => {
    const currentStatus = getStatus(status);

    if (
      currentStatus === "successful" ||
      currentStatus === "success" ||
      currentStatus === "approved"
    ) {
      return styles.success;
    }

    if (
      currentStatus === "failed" ||
      currentStatus === "rejected"
    ) {
      return styles.failed;
    }

    return styles.pending;
  };

  const getStatusLabel = (status) => {
    const currentStatus = getStatus(status);

    if (
      currentStatus === "success" ||
      currentStatus === "approved"
    ) {
      return "Successful";
    }

    return currentStatus.charAt(0).toUpperCase() +
      currentStatus.slice(1);
  };

  const printReceipt = () => {
    if (!selectedTransaction) return;
    window.print();
  };

  if (loading) {
    return (
      <div style={styles.loading}>
        <h2>Loading transactions...</h2>
      </div>
    );
  }

  return (
    <div style={styles.page}>
      <style>
        {`
          @media print {
            @page {
              size: A4;
              margin: 15mm;
            }

            body {
              background: white !important;
              color: black !important;
            }

            body * {
              visibility: hidden !important;
            }

            .receipt-print-area,
            .receipt-print-area * {
              visibility: visible !important;
            }

            .receipt-print-area {
              position: absolute !important;
              left: 0 !important;
              top: 0 !important;
              width: 100% !important;
              max-width: 100% !important;
              margin: 0 !important;
              padding: 25px !important;
              background: white !important;
              color: black !important;
              border: 1px solid #ddd !important;
              box-shadow: none !important;
            }

            .no-print {
              display: none !important;
            }
          }
        `}
      </style>

      <div style={styles.container}>
        <button
          className="no-print"
          style={styles.back}
          onClick={() => navigate("/dashboard")}
        >
          ← Back to Dashboard
        </button>

        <h1 style={styles.heading}>Transaction Centre</h1>

        <p style={styles.subtitle}>
          View your cooperative payment history and print
          individual transaction receipts.
        </p>

        <div className="no-print" style={styles.summary}>
          <strong>{transactions.length}</strong>
          <span>Total recorded transactions</span>
        </div>

        {loadError && (
          <div style={styles.error}>
            {loadError}
          </div>
        )}

        {transactions.length === 0 ? (
          <div style={styles.empty}>
            <div style={styles.emptyIcon}>📊</div>

            <h3 style={styles.emptyHeading}>
              No transactions yet
            </h3>

            <p style={styles.description}>
              Your deposits, contributions, loans, repayments
              and other recorded transactions will appear here.
            </p>
          </div>
        ) : (
          <div style={styles.list}>
            {transactions.map((transaction) => {
              const status = getStatus(transaction.status);

              return (
                <div
                  key={transaction.id}
                  style={styles.transaction}
                >
                  <div style={styles.details}>
                    <h3 style={styles.type}>
                      {transaction.type === "deposit"
                        ? "💰 Deposit"
                        : formatType(transaction.type)}
                    </h3>

                    <p style={styles.description}>
                      {transaction.description ||
                        "Cooperative transaction"}
                    </p>

                    {transaction.sender_name && (
                      <p style={styles.sender}>
                        Sender: {transaction.sender_name}
                      </p>
                    )}

                    {transaction.reference && (
                      <p style={styles.reference}>
                        Ref: {transaction.reference}
                      </p>
                    )}

                    <p style={styles.date}>
                      {formatDate(transaction.created_at)}
                    </p>

                    <span
                      style={{
                        ...styles.status,
                        ...getStatusStyle(status),
                      }}
                    >
                      {getStatusLabel(status)}
                    </span>
                  </div>

                  <div style={styles.right}>
                    <strong style={styles.amount}>
                      {formatMoney(transaction.amount)}
                    </strong>

                    <button
                      className="no-print"
                      type="button"
                      style={styles.viewButton}
                      onClick={() =>
                        setSelectedTransaction(transaction)
                      }
                    >
                      View Receipt
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <button
          className="no-print"
          type="button"
          style={styles.refreshButton}
          onClick={loadTransactions}
          disabled={loading}
        >
          Refresh Transaction History
        </button>
      </div>

      {selectedTransaction && (
        <div style={styles.modalOverlay}>
          <div style={styles.modal}>
            <div className="no-print" style={styles.modalActions}>
              <button
                type="button"
                style={styles.closeButton}
                onClick={() => setSelectedTransaction(null)}
              >
                ✕ Close
              </button>

              <button
                type="button"
                style={styles.printButton}
                onClick={printReceipt}
              >
                🖨 Print / Save PDF
              </button>
            </div>

            <div
              className="receipt-print-area"
              style={styles.receipt}
            >
              <div style={styles.receiptHeader}>
                <h2 style={styles.receiptBrand}>
                  CHSDOSA COOPERATIVE
                </h2>

                <p style={styles.receiptSubtitle}>
                  Official Transaction Record
                </p>

                <div style={styles.receiptDivider} />

                <h3 style={styles.receiptTitle}>
                  TRANSACTION RECEIPT
                </h3>
              </div>

              <div style={styles.receiptAmount}>
                {formatMoney(selectedTransaction.amount)}
              </div>

              <p style={styles.receiptAmountLabel}>
                Transaction Amount
              </p>

              <div style={styles.receiptStatus}>
                <span
                  style={{
                    ...styles.status,
                    ...getStatusStyle(
                      selectedTransaction.status
                    ),
                  }}
                >
                  {getStatusLabel(
                    selectedTransaction.status
                  ).toUpperCase()}
                </span>
              </div>

              {getStatus(selectedTransaction.status) !== "successful" &&
                getStatus(selectedTransaction.status) !== "success" &&
                getStatus(selectedTransaction.status) !== "approved" && (
                  <p style={styles.receiptNotice}>
                    {getStatus(selectedTransaction.status) === "failed" ||
                    getStatus(selectedTransaction.status) === "rejected"
                      ? "This transaction was not successful. This document is a transaction record, not proof of completed payment."
                      : "This transaction is awaiting confirmation. This document is a provisional acknowledgement, not proof of completed payment."}
                  </p>
                )}

              <div style={styles.receiptDetails}>
                <ReceiptRow
                  label="Transaction ID"
                  value={
                    selectedTransaction.original_id ||
                    selectedTransaction.id
                  }
                />

                <ReceiptRow
                  label="Transaction Type"
                  value={formatType(selectedTransaction.type)}
                />

                <ReceiptRow
                  label="Payment Sender"
                  value={
                    selectedTransaction.sender_name ||
                    "Not available"
                  }
                />

                <ReceiptRow
                  label="Payment Reference"
                  value={
                    selectedTransaction.reference ||
                    "Not available"
                  }
                />

                <ReceiptRow
                  label="Description"
                  value={
                    selectedTransaction.description ||
                    "Cooperative transaction"
                  }
                />

                <ReceiptRow
                  label="Date"
                  value={formatDate(selectedTransaction.created_at)}
                />

                <ReceiptRow
                  label="Member ID"
                  value={
                    selectedTransaction.member_id ||
                    "Not available"
                  }
                />

                <ReceiptRow
                  label="Status"
                  value={getStatusLabel(
                    selectedTransaction.status
                  ).toUpperCase()}
                />

                {selectedTransaction.review_note && (
                  <ReceiptRow
                    label="Review Note"
                    value={selectedTransaction.review_note}
                  />
                )}
              </div>

              <div style={styles.receiptFooter}>
                <p>CHSDOSA Cooperative</p>

                <p>
                  Leadership with Integrity, Unity and Progress
                </p>

                <small>
                  Keep this transaction record for your personal records.
                </small>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ReceiptRow({ label, value }) {
  return (
    <div style={styles.receiptRow}>
      <span style={styles.receiptLabel}>{label}</span>
      <strong style={styles.receiptValue}>
        {String(value)}
      </strong>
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
  },

  container: {
    width: "100%",
    maxWidth: "650px",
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
  },

  subtitle: {
    color: "var(--muted)",
    marginBottom: "25px",
    lineHeight: "1.6",
  },

  summary: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    background: "var(--surface-soft)",
    border: "1px solid var(--border)",
    padding: "15px",
    borderRadius: "12px",
    marginBottom: "20px",
    color: "var(--text)",
  },

  list: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
  },

  transaction: {
    background: "var(--surface)",
    color: "var(--text)",
    border: "1px solid var(--border)",
    padding: "18px",
    borderRadius: "15px",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "15px",
    boxShadow: "var(--shadow)",
  },

  details: {
    minWidth: 0,
    overflowWrap: "anywhere",
  },

  type: {
    margin: 0,
    fontSize: "17px",
    color: "var(--heading)",
  },

  description: {
    margin: "6px 0",
    color: "var(--muted)",
    fontSize: "14px",
  },

  sender: {
    margin: "6px 0",
    color: "var(--text)",
    fontSize: "13px",
    fontWeight: "600",
    overflowWrap: "anywhere",
  },

  reference: {
    margin: "6px 0",
    color: "var(--muted)",
    fontSize: "12px",
    overflowWrap: "anywhere",
  },

  date: {
    margin: "6px 0",
    color: "var(--muted)",
    fontSize: "12px",
  },

  right: {
    textAlign: "right",
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-end",
    gap: "10px",
    flexShrink: 0,
  },

  amount: {
    fontSize: "16px",
    color: "var(--heading)",
  },

  status: {
    display: "inline-block",
    padding: "5px 9px",
    borderRadius: "20px",
    fontSize: "11px",
    textTransform: "capitalize",
  },

  pending: {
    background: "#fff3cd",
    color: "#856404",
  },

  success: {
    background: "#d4edda",
    color: "#155724",
  },

  failed: {
    background: "#f8d7da",
    color: "#721c24",
  },

  viewButton: {
    padding: "9px 12px",
    border: "none",
    borderRadius: "8px",
    background: "var(--primary)",
    color: "#ffffff",
    fontSize: "12px",
    fontWeight: "bold",
    cursor: "pointer",
  },

  empty: {
    background: "var(--surface)",
    color: "var(--text)",
    border: "1px solid var(--border)",
    padding: "40px 20px",
    borderRadius: "18px",
    textAlign: "center",
    boxShadow: "var(--shadow)",
  },

  emptyIcon: {
    fontSize: "45px",
  },

  emptyHeading: {
    color: "var(--heading)",
  },

  refreshButton: {
    width: "100%",
    marginTop: "22px",
    padding: "13px",
    border: "1px solid var(--primary)",
    borderRadius: "9px",
    background: "transparent",
    color: "var(--primary)",
    fontWeight: "bold",
    cursor: "pointer",
  },

  error: {
    background: "#fff3cd",
    color: "#856404",
    padding: "12px",
    borderRadius: "9px",
    marginBottom: "15px",
    fontSize: "13px",
  },

  loading: {
    minHeight: "100vh",
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    background: "var(--app-bg)",
    color: "var(--text)",
  },

  modalOverlay: {
    position: "fixed",
    inset: 0,
    zIndex: 9999,
    background: "rgba(0,0,0,0.7)",
    display: "flex",
    justifyContent: "center",
    alignItems: "flex-start",
    padding: "20px",
    overflowY: "auto",
  },

  modal: {
    width: "100%",
    maxWidth: "550px",
    margin: "auto",
  },

  modalActions: {
    display: "flex",
    justifyContent: "space-between",
    gap: "10px",
    marginBottom: "15px",
  },

  closeButton: {
    padding: "12px",
    border: "1px solid var(--border)",
    borderRadius: "8px",
    background: "var(--surface)",
    color: "var(--text)",
    cursor: "pointer",
  },

  printButton: {
    padding: "12px",
    border: "none",
    borderRadius: "8px",
    background: "var(--primary)",
    color: "#ffffff",
    fontWeight: "bold",
    cursor: "pointer",
  },

  receipt: {
    background: "#ffffff",
    color: "#222222",
    padding: "25px",
    borderRadius: "12px",
    boxShadow: "0 5px 25px rgba(0,0,0,0.2)",
    overflowWrap: "anywhere",
  },

  receiptHeader: {
    textAlign: "center",
  },

  receiptBrand: {
    color: "#176b3a",
    fontSize: "22px",
    margin: "0 0 5px",
  },

  receiptSubtitle: {
    color: "#666",
    fontSize: "13px",
  },

  receiptDivider: {
    height: "2px",
    background: "#176b3a",
    margin: "18px 0",
  },

  receiptTitle: {
    letterSpacing: "1px",
    fontSize: "17px",
  },

  receiptAmount: {
    textAlign: "center",
    fontSize: "30px",
    fontWeight: "bold",
    marginTop: "25px",
    color: "#173522",
  },

  receiptAmountLabel: {
    textAlign: "center",
    color: "#777",
    fontSize: "12px",
  },

  receiptStatus: {
    textAlign: "center",
    margin: "18px 0",
  },

  receiptNotice: {
    padding: "12px",
    background: "#fff4d6",
    color: "#805b00",
    borderRadius: "8px",
    fontSize: "12px",
    lineHeight: "1.5",
  },

  receiptDetails: {
    marginTop: "20px",
    borderTop: "1px solid #ddd",
  },

  receiptRow: {
    display: "flex",
    justifyContent: "space-between",
    gap: "15px",
    padding: "13px 0",
    borderBottom: "1px solid #eeeeee",
    fontSize: "12px",
  },

  receiptLabel: {
    color: "#666",
    flexShrink: 0,
  },

  receiptValue: {
    textAlign: "right",
    color: "#222",
    overflowWrap: "anywhere",
  },

  receiptFooter: {
    textAlign: "center",
    marginTop: "30px",
    paddingTop: "15px",
    borderTop: "1px dashed #aaa",
    color: "#666",
    fontSize: "12px",
    lineHeight: "1.6",
  },
};

export default Transactions;