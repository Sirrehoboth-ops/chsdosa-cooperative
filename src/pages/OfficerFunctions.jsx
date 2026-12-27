import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";

const APP_LOGO = "/chsdosa-cooperative/chsdosa-icon.png";

const ALLOWED_POSITIONS = [
  "PRESIDENT",
  "SECRETARY",
  "TREASURER",
  "CUSTOMER CARE",
  "ROOM MONITOR",
];

function normalizePosition(value) {
  return value?.trim().toUpperCase().replace(/_/g, " ") || "";
}

function formatMoney(amount) {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    minimumFractionDigits: 2,
  }).format(Number(amount || 0));
}

function formatDate(value) {
  if (!value) return "Not available";

  return new Date(value).toLocaleString("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function getReceiptNumber(record) {
  return `CHSDOSA-WEMA-${String(record.id)
    .replace(/-/g, "")
    .slice(0, 12)
    .toUpperCase()}`;
}

function printOfficialReceipt(record) {
  if (record.status !== "successful") {
    alert("An official receipt is available only for approved deposits.");
    return;
  }

  const member = record.member || {};
  const reviewer = record.reviewer || {};

  const receiptNumber = getReceiptNumber(record);
  const amount = formatMoney(
    record.credited_amount ?? record.actual_received_amount
  );

  const printWindow = window.open(
    "",
    "_blank",
    "width=850,height=750"
  );

  if (!printWindow) {
    alert("Please allow pop-ups in your browser to print the receipt.");
    return;
  }

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <title>${escapeHtml(receiptNumber)}</title>
        <meta charset="UTF-8" />
        <style>
          * {
            box-sizing: border-box;
          }

          body {
            font-family: Arial, sans-serif;
            color: #173522;
            background: #ffffff;
            padding: 30px;
          }

          .receipt {
            max-width: 680px;
            margin: 0 auto;
            border: 2px solid #176b3a;
            border-radius: 14px;
            padding: 28px;
          }

          .header {
            text-align: center;
            border-bottom: 2px solid #176b3a;
            padding-bottom: 18px;
            margin-bottom: 20px;
          }

          .logo {
            width: 75px;
            height: 75px;
            object-fit: contain;
          }

          h1 {
            font-size: 21px;
            margin: 10px 0 5px;
            color: #176b3a;
          }

          .motto {
            font-size: 11px;
            color: #65756a;
          }

          .success {
            display: inline-block;
            padding: 8px 18px;
            border-radius: 30px;
            background: #e5f5e9;
            color: #16834a;
            font-weight: bold;
            margin: 12px 0;
          }

          .row {
            display: flex;
            justify-content: space-between;
            gap: 15px;
            padding: 12px 0;
            border-bottom: 1px solid #e5ece6;
            font-size: 13px;
          }

          .row span:first-child {
            color: #65756a;
          }

          .row strong {
            text-align: right;
            overflow-wrap: anywhere;
          }

          .amount {
            background: #edf6ef;
            border-radius: 10px;
            padding: 18px;
            text-align: center;
            margin: 20px 0;
          }

          .amount small {
            display: block;
            margin-bottom: 8px;
          }

          .amount strong {
            font-size: 27px;
            color: #176b3a;
          }

          .footer {
            text-align: center;
            margin-top: 28px;
            font-size: 11px;
            color: #65756a;
            line-height: 1.7;
          }

          .receipt-number {
            font-size: 12px;
            font-weight: bold;
            overflow-wrap: anywhere;
          }

          @media print {
            body {
              padding: 0;
            }

            .receipt {
              border: 2px solid #176b3a;
              max-width: 100%;
            }

            @page {
              size: A4;
              margin: 15mm;
            }
          }
        </style>
      </head>

      <body>
        <div class="receipt">
          <div class="header">
            <img
              class="logo"
              src="${escapeHtml(APP_LOGO)}"
              alt="CHSDOSA Logo"
            />

            <h1>CHSDOSA COOPERATIVE SOCIETY</h1>

            <div class="motto">
              Leadership with Integrity, Unity and Progress
            </div>

            <div class="success">PAYMENT SUCCESSFUL</div>

            <div class="receipt-number">
              OFFICIAL RECEIPT: ${escapeHtml(receiptNumber)}
            </div>
          </div>

          <div class="amount">
            <small>AMOUNT CREDITED TO MEMBER ACCOUNT</small>
            <strong>${escapeHtml(amount)}</strong>
          </div>

          <div class="row">
            <span>Member name</span>
            <strong>${escapeHtml(member.full_name || "Not available")}</strong>
          </div>

          <div class="row">
            <span>CHSDOSA Member ID</span>
            <strong>${escapeHtml(member.member_number || "Not available")}</strong>
          </div>

          <div class="row">
            <span>Payment method</span>
            <strong>Wema Bank Transfer</strong>
          </div>

          <div class="row">
            <span>Sender name</span>
            <strong>${escapeHtml(record.sender_name || "Not available")}</strong>
          </div>

          <div class="row">
            <span>Transfer reference</span>
            <strong>${escapeHtml(record.transfer_reference || "Not available")}</strong>
          </div>

          <div class="row">
            <span>Original submitted amount</span>
            <strong>${escapeHtml(formatMoney(record.receipt_amount))}</strong>
          </div>

          <div class="row">
            <span>Verified amount received</span>
            <strong>${escapeHtml(formatMoney(record.actual_received_amount))}</strong>
          </div>

          <div class="row">
            <span>Amount credited</span>
            <strong>${escapeHtml(amount)}</strong>
          </div>

          <div class="row">
            <span>Payment submission date</span>
            <strong>${escapeHtml(formatDate(record.created_at))}</strong>
          </div>

          <div class="row">
            <span>Verification date</span>
            <strong>${escapeHtml(formatDate(record.verified_at))}</strong>
          </div>

          <div class="row">
            <span>Verified by</span>
            <strong>${escapeHtml(reviewer.full_name || "Authorised officer")}</strong>
          </div>

          <div class="row">
            <span>Officer position</span>
            <strong>${escapeHtml(reviewer.position || "Authorised officer")}</strong>
          </div>

          <div class="row">
            <span>Transaction ID</span>
            <strong>${escapeHtml(record.transaction_id || "Not available")}</strong>
          </div>

          <div class="footer">
            This receipt confirms that the amount shown above was
            successfully credited to the member's CHSDOSA cooperative
            account after verification.

            <br /><br />

            CHSDOSA Cooperative Society<br />
            Leadership with Integrity, Unity and Progress
          </div>
        </div>

        <script>
          window.onload = function () {
            setTimeout(function () {
              window.print();
            }, 700);
          };
        </script>
      </body>
    </html>
  `;

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
}

export default function OfficerFunctions() {
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [records, setRecords] = useState([]);
  const [error, setError] = useState("");
  const [position, setPosition] = useState("");
  const [memberName, setMemberName] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [refreshing, setRefreshing] = useState(false);
  const [expandedIds, setExpandedIds] = useState([]);

  const loadHistory = useCallback(async () => {
    setRefreshing(true);
    setError("");

    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError) throw authError;

      if (!user) {
        navigate("/login", { replace: true });
        return;
      }

      // Confirm that the signed-in user has an officer assignment.
      const { data: assignment, error: assignmentError } =
        await supabase
          .from("officer_assignments")
          .select("position")
          .eq("member_id", user.id)
          .maybeSingle();

      if (assignmentError) throw assignmentError;

      const assignedPosition = normalizePosition(
        assignment?.position
      );

      if (!ALLOWED_POSITIONS.includes(assignedPosition)) {
        navigate("/dashboard", { replace: true });
        return;
      }

      setPosition(assignedPosition);

      const { data: currentMember, error: currentMemberError } =
        await supabase
          .from("members")
          .select("full_name")
          .eq("id", user.id)
          .maybeSingle();

      if (currentMemberError) throw currentMemberError;

      setMemberName(currentMember?.full_name || "Officer");

      // Load completed deposits only. Pending deposits do not belong
      // in permanent completed history.
      const { data: deposits, error: depositError } =
        await supabase
          .from("deposit_requests")
          .select(`
            id,
            member_id,
            receipt_amount,
            actual_received_amount,
            bank_fee,
            credited_amount,
            sender_name,
            transfer_reference,
            receipt_path,
            status,
            created_at,
            verified_by,
            verified_at,
            review_note,
            transaction_id,
            receipt_ocr_status,
            receipt_ocr_data,
            receipt_ocr_confidence,
            receipt_ocr_error,
            receipt_ocr_scanned_at,
            duplicate_reference_detected,
            duplicate_reference_of
          `)
          .in("status", ["successful", "failed"])
          .order("verified_at", { ascending: false });

      if (depositError) throw depositError;

      const depositRows = Array.isArray(deposits) ? deposits : [];

      if (depositRows.length === 0) {
        setRecords([]);
        return;
      }

      // Collect member and reviewer IDs for separate lookups.
      const relatedIds = [
        ...new Set(
          depositRows
            .flatMap((record) => [
              record.member_id,
              record.verified_by,
            ])
            .filter(Boolean)
        ),
      ];

      const memberMap = {};
      const reviewerPositionMap = {};

      if (relatedIds.length > 0) {
        const { data: relatedMembers, error: membersError } =
          await supabase
            .from("members")
            .select("id, full_name, member_number")
            .in("id", relatedIds);

        if (membersError) throw membersError;

        (relatedMembers || []).forEach((member) => {
          memberMap[member.id] = member;
        });

        const { data: assignments, error: assignmentsError } =
          await supabase
            .from("officer_assignments")
            .select("member_id, position")
            .in("member_id", relatedIds);

        if (assignmentsError) {
          console.error(
            "REVIEWER POSITION LOOKUP:",
            assignmentsError
          );
        } else {
          (assignments || []).forEach((item) => {
            reviewerPositionMap[item.member_id] =
              normalizePosition(item.position);
          });
        }
      }

      // Generate temporary links for the original private receipt files.
      const completedRecords = await Promise.all(
        depositRows.map(async (record) => {
          let receiptUrl = null;

          if (record.receipt_path) {
            const { data: signed, error: signedError } =
              await supabase.storage
                .from("deposit-receipts")
                .createSignedUrl(record.receipt_path, 300);

            if (signedError) {
              console.error(
                "HISTORY RECEIPT URL ERROR:",
                signedError
              );
            }

            receiptUrl = signed?.signedUrl || null;
          }

          const reviewer = memberMap[record.verified_by] || null;

          return {
            ...record,
            receipt_url: receiptUrl,
            member: memberMap[record.member_id] || null,
            reviewer: reviewer
              ? {
                  ...reviewer,
                  position:
                    reviewerPositionMap[record.verified_by] ||
                    "Officer assignment not available",
                }
              : null,
          };
        })
      );

      setRecords(completedRecords);
    } catch (loadError) {
      console.error("OFFICER FUNCTIONS HISTORY ERROR:", loadError);

      setError(
        loadError.message ||
          "Unable to load completed deposit history."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [navigate]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const toggleExpanded = (id) => {
    setExpandedIds((previous) =>
      previous.includes(id)
        ? previous.filter((item) => item !== id)
        : [...previous, id]
    );
  };

  const filteredRecords = useMemo(() => {
    const searchText = search.trim().toLowerCase();

    return records.filter((record) => {
      if (filter !== "all" && record.status !== filter) {
        return false;
      }

      const member = record.member || {};
      const reviewer = record.reviewer || {};
      const ocr = record.receipt_ocr_data || {};

      const searchable = [
        member.full_name,
        member.member_number,
        reviewer.full_name,
        reviewer.position,
        record.sender_name,
        record.transfer_reference,
        record.transaction_id,
        record.id,
        ocr.sender_name,
        ocr.sending_bank,
        ocr.transaction_reference,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return !searchText || searchable.includes(searchText);
    });
  }, [records, search, filter]);

  const approvedCount = records.filter(
    (record) => record.status === "successful"
  ).length;

  const rejectedCount = records.filter(
    (record) => record.status === "failed"
  ).length;

  const totalCredited = records
    .filter((record) => record.status === "successful")
    .reduce(
      (total, record) =>
        total +
        Number(
          record.credited_amount ??
            record.actual_received_amount ??
            0
        ),
      0
    );

  if (loading) {
    return (
      <div style={styles.center}>
        <img src={APP_LOGO} alt="CHSDOSA" style={styles.logo} />
        <h3>Loading Officer Functions...</h3>
        <p>Please wait while completed records are retrieved.</p>
      </div>
    );
  }

  return (
    <div style={styles.page}>
      <div style={styles.container}>
        <button
          type="button"
          style={styles.backButton}
          onClick={() => navigate("/officer-portal")}
        >
          ← Back to Officer Portal
        </button>

        <header style={styles.header}>
          <img src={APP_LOGO} alt="CHSDOSA" style={styles.logo} />

          <p style={styles.brand}>CHSDOSA COOPERATIVE SOCIETY</p>

          <h1>Officer Functions</h1>

          <p style={styles.subtitle}>
            Permanent financial review history and official receipts
          </p>

          <div style={styles.welcome}>
            Welcome, <strong>{memberName}</strong>
            <br />
            <span>{position}</span>
          </div>
        </header>

        <div style={styles.notice}>
          <strong>Permanent deposit history</strong>
          <p>
            This page displays completed approved and rejected deposits.
            Pending deposits remain in the Treasurer's Deposit Receipt
            Inbox. Official receipts can only be printed for successful
            deposits.
          </p>
        </div>

        <div style={styles.stats}>
          <div style={styles.statCard}>
            <span>Completed records</span>
            <strong>{records.length}</strong>
          </div>

          <div style={styles.statCard}>
            <span>Approved</span>
            <strong style={{ color: "#16834a" }}>
              {approvedCount}
            </strong>
          </div>

          <div style={styles.statCard}>
            <span>Rejected</span>
            <strong style={{ color: "#c62828" }}>
              {rejectedCount}
            </strong>
          </div>

          <div style={styles.statCard}>
            <span>Total credited</span>
            <strong style={{ fontSize: "15px" }}>
              {formatMoney(totalCredited)}
            </strong>
          </div>
        </div>

        <section style={styles.section}>
          <div style={styles.sectionHeader}>
            <div>
              <h2>🧾 Completed Deposit History</h2>
              <p>Approved and rejected Wema deposit records</p>
            </div>

            <button
              type="button"
              onClick={loadHistory}
              disabled={refreshing}
              style={styles.refreshButton}
            >
              {refreshing ? "Refreshing..." : "↻ Refresh"}
            </button>
          </div>

          {error && (
            <div style={styles.error}>
              <strong>Unable to load history</strong>
              <p>{error}</p>
              <button onClick={loadHistory} style={styles.retryButton}>
                Try Again
              </button>
            </div>
          )}

          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search member, Member ID, reference, reviewer..."
            style={styles.searchInput}
          />

          <div style={styles.filters}>
            {[
              { value: "all", label: "All records" },
              { value: "successful", label: "Approved" },
              { value: "failed", label: "Rejected" },
            ].map((item) => (
              <button
                type="button"
                key={item.value}
                onClick={() => setFilter(item.value)}
                style={{
                  ...styles.filterButton,
                  ...(filter === item.value
                    ? styles.activeFilter
                    : {}),
                }}
              >
                {item.label}
              </button>
            ))}
          </div>

          {!error && filteredRecords.length === 0 && (
            <div style={styles.empty}>
              <div style={{ fontSize: "32px" }}>📂</div>
              <strong>No completed records found</strong>
              <p>
                {records.length === 0
                  ? "Approved and rejected deposits will appear here."
                  : "Try a different search term or filter."}
              </p>
            </div>
          )}

          {filteredRecords.map((record) => {
            const member = record.member || {};
            const reviewer = record.reviewer || {};
            const ocr = record.receipt_ocr_data || {};
            const isApproved = record.status === "successful";
            const expanded = expandedIds.includes(record.id);

            const credited =
              record.credited_amount ??
              record.actual_received_amount;

            return (
              <article key={record.id} style={styles.record}>
                <div style={styles.recordTop}>
                  <div>
                    <span style={styles.smallLabel}>
                      MEMBER
                    </span>

                    <h3 style={styles.memberName}>
                      {member.full_name || "Member name unavailable"}
                    </h3>

                    <p style={styles.memberNumber}>
                      Member ID: {member.member_number || "Not available"}
                    </p>
                  </div>

                  <span
                    style={{
                      ...styles.status,
                      background: isApproved ? "#16834a" : "#c62828",
                    }}
                  >
                    {isApproved ? "APPROVED" : "REJECTED"}
                  </span>
                </div>

                <div style={styles.amountBox}>
                  <span>Original submitted amount</span>
                  <strong>{formatMoney(record.receipt_amount)}</strong>

                  {isApproved && (
                    <>
                      <span style={{ marginTop: "12px" }}>
                        Verified amount received
                      </span>
                      <strong>
                        {formatMoney(record.actual_received_amount)}
                      </strong>

                      <span style={{ marginTop: "12px" }}>
                        Amount credited to member
                      </span>
                      <strong style={{ color: "#16834a" }}>
                        {formatMoney(credited)}
                      </strong>
                    </>
                  )}
                </div>

                <div style={styles.details}>
                  <p>
                    <strong>Sender:</strong>{" "}
                    {record.sender_name || "Not provided"}
                  </p>

                  <p>
                    <strong>Transfer reference:</strong>{" "}
                    {record.transfer_reference || "Not provided"}
                  </p>

                  <p>
                    <strong>Submitted:</strong>{" "}
                    {formatDate(record.created_at)}
                  </p>

                  <p>
                    <strong>Reviewed:</strong>{" "}
                    {formatDate(record.verified_at)}
                  </p>

                  <p>
                    <strong>Reviewed by:</strong>{" "}
                    {reviewer.full_name || "Reviewer name unavailable"}
                  </p>

                  <p>
                    <strong>Reviewer position:</strong>{" "}
                    {reviewer.position || "Not available"}
                  </p>

                  {record.review_note && (
                    <p>
                      <strong>Review note:</strong> {record.review_note}
                    </p>
                  )}

                  {record.transaction_id && (
                    <p style={{ overflowWrap: "anywhere" }}>
                      <strong>Transaction ID:</strong>{" "}
                      {record.transaction_id}
                    </p>
                  )}

                  <p style={{ overflowWrap: "anywhere" }}>
                    <strong>Deposit ID:</strong> {record.id}
                  </p>
                </div>

                <button
                  type="button"
                  style={styles.expandButton}
                  onClick={() => toggleExpanded(record.id)}
                >
                  {expanded
                    ? "Hide receipt and verification details ▲"
                    : "View receipt and verification details ▼"}
                </button>

                {expanded && (
                  <div style={styles.expandedContent}>
                    <h4>Original uploaded bank receipt</h4>

                    {record.receipt_url ? (
                      record.receipt_path
                        ?.toLowerCase()
                        .endsWith(".pdf") ? (
                        <iframe
                          title="Uploaded bank receipt"
                          src={record.receipt_url}
                          style={styles.pdfFrame}
                        />
                      ) : (
                        <a
                          href={record.receipt_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <img
                            src={record.receipt_url}
                            alt="Original uploaded receipt"
                            style={styles.receiptImage}
                          />
                        </a>
                      )
                    ) : (
                      <p style={styles.muted}>
                        Original receipt is unavailable or its access
                        link could not be generated.
                      </p>
                    )}

                    <h4>OCR extracted information</h4>

                    <div style={styles.ocrBox}>
                      <p>
                        <strong>OCR status:</strong>{" "}
                        {record.receipt_ocr_status || "Not scanned"}
                      </p>

                      <p>
                        <strong>Sender name:</strong>{" "}
                        {ocr.sender_name || "Not detected"}
                      </p>

                      <p>
                        <strong>Sending bank:</strong>{" "}
                        {ocr.sending_bank || "Not detected"}
                      </p>

                      <p>
                        <strong>Amount on receipt:</strong>{" "}
                        {ocr.amount !== null && ocr.amount !== undefined
                          ? formatMoney(ocr.amount)
                          : "Not detected"}
                      </p>

                      <p>
                        <strong>OCR reference:</strong>{" "}
                        {ocr.transaction_reference || "Not detected"}
                      </p>

                      <p>
                        <strong>OCR transaction date/time:</strong>{" "}
                        {ocr.transaction_datetime || "Not detected"}
                      </p>

                      <p>
                        <strong>OCR confidence:</strong>{" "}
                        {record.receipt_ocr_confidence !== null &&
                        record.receipt_ocr_confidence !== undefined
                          ? `${Number(
                              record.receipt_ocr_confidence
                            ).toFixed(1)}%`
                          : "Not available"}
                      </p>

                      <p>
                        <strong>OCR scanned:</strong>{" "}
                        {formatDate(record.receipt_ocr_scanned_at)}
                      </p>

                      {record.receipt_ocr_error && (
                        <p style={{ color: "#b42318" }}>
                          <strong>OCR error:</strong>{" "}
                          {record.receipt_ocr_error}
                        </p>
                      )}

                      <p style={styles.ocrDisclaimer}>
                        OCR is a computer reading of the uploaded
                        receipt. It is not proof of bank payment.
                      </p>
                    </div>

                    <h4>Duplicate reference information</h4>

                    <div style={styles.ocrBox}>
                      <p>
                        <strong>Duplicate flagged:</strong>{" "}
                        {record.duplicate_reference_detected
                          ? "Yes"
                          : "No"}
                      </p>

                      <p>
                        <strong>Original deposit reference:</strong>{" "}
                        {record.duplicate_reference_of || "None"}
                      </p>
                    </div>

                    {isApproved && (
                      <div style={styles.officialReceipt}>
                        <h4>Official CHSDOSA payment receipt</h4>

                        <p>
                          Receipt number:{" "}
                          <strong>{getReceiptNumber(record)}</strong>
                        </p>

                        <p>
                          Credited amount:{" "}
                          <strong>{formatMoney(credited)}</strong>
                        </p>

                        <button
                          type="button"
                          style={styles.printButton}
                          onClick={() => printOfficialReceipt(record)}
                        >
                          🖨️ Print / Save Official Receipt as PDF
                        </button>
                      </div>
                    )}

                    {!isApproved && (
                      <div style={styles.rejectedNotice}>
                        This deposit was rejected. No successful-payment
                        receipt is available for this record.
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </section>

        <button
          type="button"
          style={styles.bottomButton}
          onClick={() => navigate("/officer-portal")}
        >
          Return to Officer Portal
        </button>

        <footer style={styles.footer}>
          CHSDOSA Cooperative Society
          <br />
          Leadership with Integrity, Unity and Progress
        </footer>
      </div>
    </div>
  );
}

const styles = {
  page: {
    minHeight: "100vh",
    background: "linear-gradient(180deg, #f4f8f3, #eaf1eb)",
    color: "#173522",
    padding: "20px 13px 35px",
    fontFamily: "Arial, sans-serif",
    boxSizing: "border-box",
  },

  container: {
    maxWidth: "650px",
    margin: "0 auto",
  },

  center: {
    minHeight: "100vh",
    display: "flex",
    flexDirection: "column",
    justifyContent: "center",
    alignItems: "center",
    textAlign: "center",
    padding: "20px",
    background: "#f4f8f3",
    color: "#173522",
    fontFamily: "Arial, sans-serif",
  },

  logo: {
    width: "70px",
    height: "70px",
    objectFit: "contain",
    borderRadius: "14px",
    background: "#ffffff",
    padding: "4px",
  },

  backButton: {
    border: "none",
    background: "transparent",
    color: "#176b3a",
    fontWeight: "700",
    padding: "9px 0",
    cursor: "pointer",
  },

  header: {
    textAlign: "center",
    padding: "20px 8px",
  },

  brand: {
    fontSize: "10px",
    fontWeight: "800",
    letterSpacing: "1px",
    color: "#176b3a",
  },

  subtitle: {
    fontSize: "12px",
    color: "#68766d",
    lineHeight: 1.6,
  },

  welcome: {
    display: "inline-block",
    background: "#123b25",
    color: "#ffffff",
    padding: "11px 18px",
    borderRadius: "10px",
    fontSize: "12px",
    lineHeight: 1.7,
    marginTop: "10px",
  },

  notice: {
    background: "#fff6df",
    color: "#594719",
    border: "1px solid #ead69b",
    padding: "14px",
    borderRadius: "12px",
    fontSize: "12px",
    lineHeight: 1.6,
    marginBottom: "15px",
  },

  stats: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "9px",
    marginBottom: "15px",
  },

  statCard: {
    background: "#ffffff",
    border: "1px solid #e0e9e1",
    borderRadius: "12px",
    padding: "13px 10px",
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    fontSize: "11px",
    color: "#68766d",
    overflowWrap: "anywhere",
  },

  section: {
    background: "#ffffff",
    border: "1px solid #e0e9e1",
    borderRadius: "16px",
    padding: "15px",
  },

  sectionHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "10px",
    flexWrap: "wrap",
    marginBottom: "15px",
  },

  refreshButton: {
    background: "#176b3a",
    color: "#ffffff",
    border: "none",
    borderRadius: "8px",
    padding: "10px 12px",
    fontWeight: "700",
    cursor: "pointer",
  },

  searchInput: {
    width: "100%",
    boxSizing: "border-box",
    padding: "12px",
    border: "1px solid #cbd8ce",
    borderRadius: "9px",
    fontSize: "13px",
    marginBottom: "12px",
    color: "#173522",
    background: "#ffffff",
  },

  filters: {
    display: "flex",
    gap: "7px",
    flexWrap: "wrap",
    marginBottom: "15px",
  },

  filterButton: {
    background: "#edf3ee",
    color: "#365342",
    border: "1px solid #d7e3d9",
    borderRadius: "20px",
    padding: "8px 12px",
    fontSize: "11px",
    cursor: "pointer",
  },

  activeFilter: {
    background: "#176b3a",
    borderColor: "#176b3a",
    color: "#ffffff",
    fontWeight: "700",
  },

  record: {
    background: "#fbfdfb",
    border: "1px solid #dce8de",
    borderRadius: "12px",
    padding: "13px",
    marginTop: "12px",
    overflowWrap: "anywhere",
  },

  recordTop: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: "10px",
    flexWrap: "wrap",
  },

  smallLabel: {
    fontSize: "9px",
    color: "#718278",
    fontWeight: "800",
    letterSpacing: "1px",
  },

  memberName: {
    fontSize: "15px",
    margin: "5px 0",
  },

  memberNumber: {
    color: "#68766d",
    fontSize: "11px",
    margin: "3px 0",
  },

  status: {
    color: "#ffffff",
    fontSize: "9px",
    fontWeight: "800",
    padding: "6px 9px",
    borderRadius: "20px",
  },

  amountBox: {
    display: "flex",
    flexDirection: "column",
    gap: "5px",
    background: "#edf5ee",
    borderRadius: "10px",
    padding: "12px",
    marginTop: "13px",
    fontSize: "11px",
    color: "#68766d",
  },

  details: {
    fontSize: "11px",
    lineHeight: 1.65,
    marginTop: "12px",
  },

  expandButton: {
    width: "100%",
    background: "#e5f1e7",
    color: "#176b3a",
    border: "1px solid #c8ddcc",
    padding: "11px",
    borderRadius: "9px",
    fontWeight: "700",
    fontSize: "11px",
    marginTop: "12px",
    cursor: "pointer",
  },

  expandedContent: {
    borderTop: "1px solid #dce8de",
    marginTop: "14px",
    paddingTop: "10px",
  },

  receiptImage: {
    width: "100%",
    maxHeight: "450px",
    objectFit: "contain",
    display: "block",
    borderRadius: "9px",
    background: "#edf1ed",
  },

  pdfFrame: {
    width: "100%",
    height: "420px",
    border: "1px solid #dce8de",
    borderRadius: "9px",
    background: "#ffffff",
  },

  ocrBox: {
    background: "#f1f6f2",
    border: "1px solid #dce8de",
    borderRadius: "9px",
    padding: "12px",
    fontSize: "11px",
    lineHeight: 1.6,
    overflowWrap: "anywhere",
  },

  ocrDisclaimer: {
    color: "#8a6515",
    fontSize: "10px",
    borderTop: "1px solid #e1e8e1",
    paddingTop: "8px",
  },

  officialReceipt: {
    background: "#eaf5ec",
    border: "1px solid #b9d3bf",
    borderRadius: "11px",
    padding: "13px",
    marginTop: "15px",
    fontSize: "12px",
  },

  printButton: {
    width: "100%",
    background: "#176b3a",
    color: "#ffffff",
    border: "none",
    borderRadius: "9px",
    padding: "13px",
    fontWeight: "800",
    cursor: "pointer",
    marginTop: "8px",
  },

  rejectedNotice: {
    background: "#fff0f0",
    color: "#9b2020",
    border: "1px solid #e4a4a4",
    borderRadius: "9px",
    padding: "12px",
    fontSize: "11px",
    marginTop: "15px",
    lineHeight: 1.6,
  },

  empty: {
    textAlign: "center",
    padding: "30px 12px",
    color: "#68766d",
    fontSize: "12px",
  },

  muted: {
    color: "#68766d",
    fontSize: "11px",
  },

  error: {
    background: "#fff0f0",
    color: "#9b2020",
    border: "1px solid #e4a4a4",
    borderRadius: "10px",
    padding: "13px",
    marginBottom: "13px",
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

  bottomButton: {
    width: "100%",
    background: "#176b3a",
    color: "#ffffff",
    border: "none",
    borderRadius: "10px",
    padding: "14px",
    fontWeight: "800",
    cursor: "pointer",
    marginTop: "17px",
  },

  footer: {
    textAlign: "center",
    color: "#849187",
    fontSize: "10px",
    lineHeight: 1.7,
    marginTop: "22px",
  },
};