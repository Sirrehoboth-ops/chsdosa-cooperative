import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { adminSupabase } from "../lib/supabase";

const LOGO = "/chsdosa-cooperative/chsdosa-icon.png";

const MENU = [
  { id: "overview", icon: "📊", label: "Overview" },
  { id: "members", icon: "👥", label: "Members" },
  { id: "payments", icon: "💳", label: "Payments" },
  { id: "loans", icon: "🏦", label: "Loans" },
  { id: "officers", icon: "👔", label: "Officers" },
  { id: "meetings", icon: "🎙️", label: "Meetings" },
  { id: "restrictions", icon: "🔒", label: "Restrictions" },
  { id: "security", icon: "🛡️", label: "Security & Audit" },
  { id: "settings", icon: "⚙️", label: "Settings" },
];

export default function AdminDashboard() {
  const navigate = useNavigate();

  const [admin, setAdmin] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activePage, setActivePage] = useState("overview");
  const [menuOpen, setMenuOpen] = useState(false);

  const [stats, setStats] = useState({
    members: 0,
    savings: 0,
    development: 0,
    meetings: 0,
    pendingPayments: 0,
    loans: 0,
  });

  useEffect(() => {
    checkAdminAccess();
  }, []);

  async function checkAdminAccess() {
    try {
      setLoading(true);

      const {
        data: { session },
        error: sessionError,
      } = await adminSupabase.auth.getSession();

      if (sessionError || !session?.user) {
        navigate("/admin-login", { replace: true });
        return;
      }

      const { data, error } = await adminSupabase
        .from("admin_users")
        .select("id, full_name, role, admin_slot, is_active")
        .eq("id", session.user.id)
        .eq("role", "general_admin")
        .eq("is_active", true)
        .maybeSingle();

      if (error || !data) {
        await adminSupabase.auth.signOut();
        navigate("/admin-login", { replace: true });
        return;
      }

      setAdmin(data);
      await loadDashboardStats();
    } catch (error) {
      console.error("Admin access error:", error);
      await adminSupabase.auth.signOut();
      navigate("/admin-login", { replace: true });
    } finally {
      setLoading(false);
    }
  }

  async function loadDashboardStats() {
    try {
      const [
        membersResult,
        transactionsResult,
        contributionsResult,
      ] = await Promise.all([
        adminSupabase
          .from("members")
          .select("id", { count: "exact", head: true }),

        adminSupabase
          .from("transactions")
          .select("amount, type, status"),

        adminSupabase
          .from("contributions")
          .select("amount, status"),
      ]);

      const membersCount = membersResult.count || 0;

      let savings = 0;
      let pendingPayments = 0;

      if (!transactionsResult.error && transactionsResult.data) {
        transactionsResult.data.forEach((item) => {
          const amount = Number(item.amount || 0);

          if (
            ["success", "completed", "approved"].includes(item.status)
          ) {
            if (["savings", "deposit"].includes(item.type)) {
              savings += amount;
            }
          }

          if (item.status === "pending") {
            pendingPayments += 1;
          }
        });
      }

      let development = 0;
      let meetings = 0;

      if (!contributionsResult.error && contributionsResult.data) {
        contributionsResult.data.forEach((item) => {
          if (
            ["success", "completed", "approved"].includes(item.status)
          ) {
            development += Number(item.amount || 0);
          }
        });
      }

      setStats({
        members: membersCount,
        savings,
        development,
        meetings,
        pendingPayments,
        loans: 0,
      });
    } catch (error) {
      console.error("Dashboard statistics error:", error);
    }
  }

  async function handleLogout() {
    const confirmed = window.confirm(
      "Are you sure you want to log out of General Administration?"
    );

    if (!confirmed) return;

    await adminSupabase.auth.signOut();
    navigate("/admin-login", { replace: true });
  }

  function openPage(page) {
    if (page === "members") {
      navigate("/admin-members");
      return;
    }

    setActivePage(page);
    setMenuOpen(false);
  }

  function formatMoney(amount) {
    return `₦${Number(amount || 0).toLocaleString("en-NG", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }

  if (loading) {
    return (
      <div style={styles.loadingScreen}>
        <img src={LOGO} alt="CHSDOSA" style={styles.loadingLogo} />

        <div style={styles.spinner}></div>

        <h2 style={{ marginBottom: 6 }}>
          Checking Administration Access
        </h2>

        <p style={{ color: "#64748b", marginTop: 0 }}>
          Please wait...
        </p>
      </div>
    );
  }

  return (
    <div style={styles.app}>
      {/* SIDEBAR */}
      <aside
        style={{
          ...styles.sidebar,
          ...(menuOpen ? styles.sidebarOpen : {}),
        }}
      >
        <div style={styles.brand}>
          <img src={LOGO} alt="CHSDOSA" style={styles.logo} />

          <div>
            <div style={styles.brandTitle}>CHSDOSA</div>
            <div style={styles.brandSubtitle}>
              General Administration
            </div>
          </div>
        </div>

        <div style={styles.adminBox}>
          <div style={styles.adminAvatar}>
            {(admin?.full_name || "A").charAt(0).toUpperCase()}
          </div>

          <div style={{ minWidth: 0 }}>
            <strong style={styles.adminName}>
              {admin?.full_name || "Administrator"}
            </strong>

            <div style={styles.adminRole}>
              General Administrator {admin?.admin_slot}
            </div>
          </div>
        </div>

        <nav style={styles.navigation}>
          {MENU.map((item) => (
            <button
              key={item.id}
              onClick={() => openPage(item.id)}
              style={{
                ...styles.menuButton,
                ...(activePage === item.id
                  ? styles.menuButtonActive
                  : {}),
              }}
            >
              <span style={styles.menuIcon}>{item.icon}</span>
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <button onClick={handleLogout} style={styles.logoutButton}>
          🚪 <span>Logout</span>
        </button>
      </aside>

      {/* MAIN */}
      <main style={styles.main}>
        <header style={styles.header}>
          <button
            onClick={() => setMenuOpen((value) => !value)}
            style={styles.mobileMenuButton}
          >
            ☰
          </button>

          <div>
            <h1 style={styles.pageTitle}>
              {MENU.find((item) => item.id === activePage)?.label ||
                "Overview"}
            </h1>

            <p style={styles.pageSubtitle}>
              CHSDOSA Cooperative Administration Center
            </p>
          </div>

          <div style={styles.headerRight}>
            <div style={styles.statusBadge}>
              <span style={styles.statusDot}></span>
              System Active
            </div>
          </div>
        </header>

        <section style={styles.content}>
          {/* OVERVIEW */}
          {activePage === "overview" && (
            <>
              <div style={styles.welcomeCard}>
                <div>
                  <div style={styles.welcomeSmall}>
                    GENERAL ADMINISTRATION
                  </div>

                  <h2 style={styles.welcomeTitle}>
                    Welcome, {admin?.full_name || "Administrator"}
                  </h2>

                  <p style={styles.welcomeText}>
                    You have full administrative access to the
                    CHSDOSA Cooperative system.
                  </p>
                </div>

                <div style={styles.slotBadge}>
                  ADMIN SLOT {admin?.admin_slot}
                </div>
              </div>

              <div style={styles.statsGrid}>
                <StatCard
                  icon="👥"
                  title="Total Members"
                  value={stats.members.toLocaleString()}
                />

                <StatCard
                  icon="💰"
                  title="Total Savings"
                  value={formatMoney(stats.savings)}
                />

                <StatCard
                  icon="📈"
                  title="Development"
                  value={formatMoney(stats.development)}
                />

                <StatCard
                  icon="🎙️"
                  title="Meeting Charges"
                  value={formatMoney(stats.meetings)}
                />

                <StatCard
                  icon="⏳"
                  title="Pending Payments"
                  value={stats.pendingPayments.toLocaleString()}
                />

                <StatCard
                  icon="🏦"
                  title="Loan Records"
                  value={stats.loans.toLocaleString()}
                />
              </div>

              <div style={styles.sectionTitle}>
                Administration Modules
              </div>

              <div style={styles.moduleGrid}>
                {MENU.filter((item) => item.id !== "overview").map(
                  (item) => (
                    <button
                      key={item.id}
                      onClick={() => openPage(item.id)}
                      style={styles.moduleCard}
                    >
                      <div style={styles.moduleIcon}>{item.icon}</div>

                      <div>
                        <strong>{item.label}</strong>
                        <p>
                          Manage {item.label.toLowerCase()} from
                          General Administration.
                        </p>
                      </div>

                      <span style={styles.arrow}>›</span>
                    </button>
                  )
                )}
              </div>

              <div style={styles.securityNotice}>
                <div style={styles.securityIcon}>🛡️</div>

                <div>
                  <strong>Administrator Security</strong>
                  <p>
                    This dashboard is restricted to authorized
                    General Administrators. Member accounts do not
                    receive access to this area.
                  </p>
                </div>
              </div>
            </>
          )}

          {/* OFFICER MANAGEMENT */}
          {activePage === "officers" && (
            <OfficerManagement adminId={admin?.id} />
          )}

          {/* OTHER MODULES */}
          {activePage !== "overview" &&
            activePage !== "officers" && (
              <ModulePlaceholder
                title={
                  MENU.find((item) => item.id === activePage)?.label
                }
                icon={
                  MENU.find((item) => item.id === activePage)?.icon
                }
                onBack={() => openPage("overview")}
              />
            )}
        </section>
      </main>
    </div>
  );
}

/* =====================================================
   OFFICER MANAGEMENT
===================================================== */

function OfficerManagement({ adminId }) {
  const [officers, setOfficers] = useState([]);
  const [members, setMembers] = useState([]);
  const [searchResults, setSearchResults] = useState([]);

  const [position, setPosition] = useState("president");
  const [memberId, setMemberId] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedMember, setSelectedMember] = useState(null);

  const [editing, setEditing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState("success");

  const positions = [
    "president",
    "secretary",
    "treasurer",
    "customer_care",
    "room_monitor",
  ];

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function searchMembers() {
      const term = searchTerm.trim();

      if (term.length < 2) {
        setSearchResults([]);
        setSearching(false);
        return;
      }

      setSearching(true);

      try {
        const safeTerm = term.replace(/[,%()]/g, " ").trim();

        if (!safeTerm) {
          setSearchResults([]);
          return;
        }

        const pattern = `%${safeTerm}%`;

        const { data, error } = await adminSupabase
          .from("members")
          .select("id, full_name, email, phone, member_number")
          .eq("is_active", true)
          .or(
            `full_name.ilike.${pattern},email.ilike.${pattern},phone.ilike.${pattern},member_number.ilike.${pattern}`
          )
          .order("full_name")
          .limit(15);

        if (error) throw error;

        if (!cancelled) {
          const available = (data || []).filter((member) => {
            return !officers.some(
              (officer) =>
                officer.member_id === member.id &&
                officer.id !== editing?.id
            );
          });

          setSearchResults(available);
        }
      } catch (error) {
        console.error("Member search error:", error);

        if (!cancelled) {
          setSearchResults([]);
          showMessage(
            error.message || "Unable to search members.",
            "error"
          );
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }

    const timer = setTimeout(searchMembers, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchTerm, officers, editing]);

  function showMessage(text, type = "success") {
    setMessage(text);
    setMessageType(type);
  }

  async function loadData() {
    setLoading(true);

    try {
      const { data: officerData, error: officerError } =
        await adminSupabase
          .from("officer_assignments")
          .select("id, position, member_id, assigned_by, assigned_at")
          .order("position");

      if (officerError) throw officerError;

      const officerList = officerData || [];
      const memberIds = officerList.map((item) => item.member_id);

      let memberList = [];

      if (memberIds.length > 0) {
        const { data, error } = await adminSupabase
          .from("members")
          .select("id, full_name, email, phone, member_number")
          .in("id", memberIds);

        if (error) throw error;
        memberList = data || [];
      }

      setOfficers(officerList);
      setMembers(memberList);
    } catch (error) {
      console.error("Officer loading error:", error);

      showMessage(
        error.message || "Unable to load officer records.",
        "error"
      );
    } finally {
      setLoading(false);
    }
  }

  function getMember(id) {
    return members.find((member) => member.id === id);
  }

  function formatPosition(value) {
    return value
      .replace(/_/g, " ")
      .replace(/\b\w/g, (character) => character.toUpperCase());
  }

  function selectMember(member) {
    setSelectedMember(member);
    setMemberId(member.id);
    setSearchTerm(member.full_name || "");
    setSearchResults([]);
    showMessage("");
  }

  async function startEditing(officer) {
    setEditing(officer);
    setPosition(officer.position);
    setMemberId(officer.member_id);
    showMessage("");

    let member = getMember(officer.member_id);

    if (!member) {
      const { data, error } = await adminSupabase
        .from("members")
        .select("id, full_name, email, phone, member_number")
        .eq("id", officer.member_id)
        .maybeSingle();

      if (error) {
        showMessage("Unable to load the selected member.", "error");
        return;
      }

      member = data;
    }

    setSelectedMember(member || null);
    setSearchTerm(member?.full_name || "");
    setSearchResults([]);
  }

  function resetForm() {
    setEditing(null);
    setPosition("president");
    setMemberId("");
    setSelectedMember(null);
    setSearchTerm("");
    setSearchResults([]);
  }

  async function saveAppointment(event) {
    event.preventDefault();

    if (saving) return;

    if (!adminId) {
      showMessage(
        "Administrator identity could not be verified.",
        "error"
      );
      return;
    }

    if (!memberId) {
      showMessage("Please search and select a member.", "error");
      return;
    }

    if (!positions.includes(position)) {
      showMessage("Invalid officer position selected.", "error");
      return;
    }

    setSaving(true);
    showMessage("");

    try {
      const duplicatePosition = officers.find(
        (item) =>
          item.position === position &&
          item.id !== editing?.id
      );

      const duplicateMember = officers.find(
        (item) =>
          item.member_id === memberId &&
          item.id !== editing?.id
      );

      if (duplicatePosition) {
        throw new Error(
          "This position already has an appointed officer."
        );
      }

      if (duplicateMember) {
        throw new Error(
          "This member already holds another officer position."
        );
      }

      let result;

      if (editing) {
        result = await adminSupabase
          .from("officer_assignments")
          .update({
            position,
            member_id: memberId,
            assigned_by: adminId,
            updated_at: new Date().toISOString(),
          })
          .eq("id", editing.id);
      } else {
        result = await adminSupabase
          .from("officer_assignments")
          .insert({
            position,
            member_id: memberId,
            assigned_by: adminId,
          });
      }

      if (result.error) throw result.error;

      showMessage(
        editing
          ? "Officer appointment updated successfully."
          : "Officer appointed successfully."
      );

      resetForm();
      await loadData();
    } catch (error) {
      console.error("Officer appointment error:", error);

      showMessage(
        error.message || "Unable to save appointment.",
        "error"
      );
    } finally {
      setSaving(false);
    }
  }

  async function removeOfficer(officer) {
    if (saving) return;

    const member = getMember(officer.member_id);
    const memberName = member?.full_name || "this officer";

    const confirmed = window.confirm(
      `Are you sure you want to remove ${memberName} from ${formatPosition(
        officer.position
      )}?`
    );

    if (!confirmed) return;

    setSaving(true);
    showMessage("");

    try {
      const { error } = await adminSupabase
        .from("officer_assignments")
        .delete()
        .eq("id", officer.id);

      if (error) throw error;

      if (editing?.id === officer.id) resetForm();

      showMessage("Officer appointment removed successfully.");
      await loadData();
    } catch (error) {
      console.error("Officer removal error:", error);

      showMessage(
        error.message || "Unable to remove appointment.",
        "error"
      );
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div style={styles.officerLoading}>
        <div style={styles.spinner}></div>
        <p>Loading officer appointments...</p>
      </div>
    );
  }

  return (
    <div style={styles.officerPage}>
      <div>
        <h2 style={styles.officerHeading}>Officer Management</h2>
        <p style={styles.officerSubtitle}>
          Search for a cooperative member and appoint them to an
          available CHSDOSA officer position.
        </p>
      </div>

      {message && (
        <div
          role="status"
          style={{
            ...styles.officerMessage,
            ...(messageType === "error"
              ? styles.officerMessageError
              : styles.officerMessageSuccess),
          }}
        >
          {message}
        </div>
      )}

      <div style={styles.officerCard}>
        <h3 style={styles.officerCardTitle}>
          {editing ? "Change Officer Appointment" : "Appoint an Officer"}
        </h3>

        <form onSubmit={saveAppointment}>
          <label style={styles.officerLabel}>
            Officer Position
          </label>

          <select
            value={position}
            onChange={(event) => setPosition(event.target.value)}
            disabled={saving}
            required
            style={styles.officerInput}
          >
            {positions.map((item) => {
              const occupied = officers.some(
                (officer) =>
                  officer.position === item &&
                  officer.id !== editing?.id
              );

              return (
                <option
                  key={item}
                  value={item}
                  disabled={occupied}
                >
                  {formatPosition(item)}
                  {occupied ? " (Already appointed)" : ""}
                </option>
              );
            })}
          </select>

          <label style={styles.officerLabel}>
            Search Cooperative Members
          </label>

          <input
            type="search"
            value={searchTerm}
            onChange={(event) => {
              setSearchTerm(event.target.value);
              setSelectedMember(null);
              setMemberId("");
            }}
            placeholder="Enter name, phone, email or member number..."
            disabled={saving}
            style={styles.officerInput}
          />

          {searching && (
            <p style={styles.officerHint}>Searching members...</p>
          )}

          {!searching &&
            searchTerm.trim().length >= 2 &&
            searchResults.length === 0 &&
            !selectedMember && (
              <p style={styles.officerHint}>
                No available matching members found.
              </p>
            )}

          {searchResults.length > 0 && (
            <div
              style={{
                border: "1px solid #cbd5e1",
                borderRadius: 10,
                marginTop: 8,
                overflow: "hidden",
                background: "#fff",
              }}
            >
              {searchResults.map((member) => (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => selectMember(member)}
                  style={{
                    display: "block",
                    width: "100%",
                    textAlign: "left",
                    padding: 12,
                    border: "none",
                    borderBottom: "1px solid #e2e8f0",
                    background: "#fff",
                    cursor: "pointer",
                    color: "#0f172a",
                  }}
                >
                  <strong>{member.full_name}</strong>

                  <div style={styles.officerHint}>
                    {member.member_number
                      ? `Member No: ${member.member_number}`
                      : "No member number"}
                    {member.phone ? ` · ${member.phone}` : ""}
                  </div>

                  {member.email && (
                    <div style={styles.officerHint}>
                      {member.email}
                    </div>
                  )}
                </button>
              ))}
            </div>
          )}

          {selectedMember && (
            <div
              style={{
                marginTop: 12,
                padding: 13,
                borderRadius: 10,
                background: "#ecfdf5",
                border: "1px solid #a7f3d0",
                color: "#047857",
              }}
            >
              <strong>Selected Member</strong>
              <p style={{ margin: "5px 0" }}>
                {selectedMember.full_name}
              </p>
              <span style={{ fontSize: 12 }}>
                {selectedMember.member_number || "No member number"}
                {selectedMember.phone
                  ? ` · ${selectedMember.phone}`
                  : ""}
              </span>

              <button
                type="button"
                onClick={() => {
                  setSelectedMember(null);
                  setMemberId("");
                  setSearchTerm("");
                }}
                style={{
                  display: "block",
                  marginTop: 8,
                  padding: 0,
                  border: "none",
                  background: "transparent",
                  color: "#047857",
                  cursor: "pointer",
                  fontWeight: 700,
                }}
              >
                Change selected member
              </button>
            </div>
          )}

          <div style={styles.officerFormActions}>
            <button
              type="submit"
              disabled={saving || !memberId}
              style={{
                ...styles.officerPrimaryButton,
                opacity: saving || !memberId ? 0.6 : 1,
              }}
            >
              {saving
                ? "Please wait..."
                : editing
                ? "Update Appointment"
                : "Appoint Officer"}
            </button>

            {editing && (
              <button
                type="button"
                onClick={resetForm}
                disabled={saving}
                style={styles.officerSecondaryButton}
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      </div>

      <div style={styles.officerCard}>
        <div style={styles.officerListHeader}>
          <div>
            <h3 style={styles.officerCardTitle}>
              Current Appointments
            </h3>

            <p style={styles.officerSubtitle}>
              {officers.length} of {positions.length} positions filled
            </p>
          </div>

          <button
            type="button"
            onClick={loadData}
            disabled={saving}
            style={styles.officerSecondaryButton}
          >
            ↻ Refresh
          </button>
        </div>

        {positions.map((item) => {
          const officer = officers.find(
            (record) => record.position === item
          );

          const member = officer
            ? getMember(officer.member_id)
            : null;

          return (
            <div key={item} style={styles.officerRow}>
              <div style={styles.officerDetails}>
                <strong style={styles.officerPosition}>
                  {formatPosition(item)}
                </strong>

                <div style={styles.officerMemberName}>
                  {member
                    ? member.full_name
                    : officer
                    ? "Member details unavailable"
                    : "Not yet appointed"}
                </div>

                {member?.member_number && (
                  <div style={styles.officerHint}>
                    Member No: {member.member_number}
                  </div>
                )}

                {member?.phone && (
                  <div style={styles.officerHint}>
                    Phone: {member.phone}
                  </div>
                )}

                {member?.email && (
                  <div style={styles.officerHint}>
                    Email: {member.email}
                  </div>
                )}
              </div>

              {officer ? (
                <div style={styles.officerActions}>
                  <button
                    type="button"
                    onClick={() => startEditing(officer)}
                    disabled={saving}
                    style={styles.officerChangeButton}
                  >
                    Change
                  </button>

                  <button
                    type="button"
                    onClick={() => removeOfficer(officer)}
                    disabled={saving}
                    style={styles.officerRemoveButton}
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <span style={styles.officerVacant}>Vacant</span>
              )}
            </div>
          );
        })}
      </div>

      <div style={styles.officerSecurityNotice}>
        <strong>Administration Security</strong>
        <p>
          Only authorized General Administrators can manage officer
          appointments. Database permissions continue to control
          appointment changes.
        </p>
      </div>
    </div>
  );
}

/* =====================================================
   REUSABLE DASHBOARD COMPONENTS
===================================================== */

function StatCard({ icon, title, value }) {
  return (
    <div style={styles.statCard}>
      <div style={styles.statIcon}>{icon}</div>

      <div style={{ minWidth: 0 }}>
        <div style={styles.statTitle}>{title}</div>
        <div style={styles.statValue}>{value}</div>
      </div>
    </div>
  );
}

function ModulePlaceholder({ title, icon, onBack }) {
  return (
    <div style={styles.placeholder}>
      <div style={styles.placeholderIcon}>{icon}</div>

      <h2>{title}</h2>

      <p>
        This administration module is ready for integration.
        We will connect it to the CHSDOSA Cooperative database
        next.
      </p>

      <button onClick={onBack} style={styles.backButton}>
        ← Back to Overview
      </button>
    </div>
  );
}

/* =====================================================
   STYLES
===================================================== */

const styles = {
  app: {
    minHeight: "100vh",
    background: "#f8fafc",
    color: "#0f172a",
    display: "flex",
    fontFamily:
      "Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  },

  loadingScreen: {
    minHeight: "100vh",
    width: "100%",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    background: "#f8fafc",
    textAlign: "center",
  },

  loadingLogo: {
    width: 90,
    height: 90,
    objectFit: "contain",
    marginBottom: 20,
  },

  spinner: {
    width: 30,
    height: 30,
    border: "3px solid #e2e8f0",
    borderTop: "3px solid #0f766e",
    borderRadius: "50%",
    animation: "spin 1s linear infinite",
    marginBottom: 18,
  },

  sidebar: {
    width: 260,
    minHeight: "100vh",
    background: "#0f172a",
    color: "#fff",
    padding: 18,
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    position: "fixed",
    left: 0,
    top: 0,
    bottom: 0,
    zIndex: 50,
  },

  sidebarOpen: {
    transform: "translateX(0)",
  },

  brand: {
    display: "flex",
    alignItems: "center",
    gap: 11,
    padding: "8px 5px 22px",
  },

  logo: {
    width: 46,
    height: 46,
    objectFit: "contain",
    borderRadius: 12,
    background: "#fff",
  },

  brandTitle: {
    fontSize: 18,
    fontWeight: 800,
  },

  brandSubtitle: {
    fontSize: 11,
    color: "#94a3b8",
    marginTop: 2,
  },

  adminBox: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    background: "#1e293b",
    padding: 12,
    borderRadius: 14,
    marginBottom: 18,
  },

  adminAvatar: {
    width: 40,
    height: 40,
    borderRadius: "50%",
    background: "#0f766e",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontWeight: 800,
  },

  adminName: {
    display: "block",
    fontSize: 13,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    maxWidth: 165,
  },

  adminRole: {
    fontSize: 10,
    color: "#94a3b8",
    marginTop: 3,
  },

  navigation: {
    display: "flex",
    flexDirection: "column",
    gap: 5,
    flex: 1,
  },

  menuButton: {
    width: "100%",
    border: "none",
    background: "transparent",
    color: "#cbd5e1",
    padding: "11px 12px",
    borderRadius: 10,
    display: "flex",
    alignItems: "center",
    gap: 11,
    textAlign: "left",
    cursor: "pointer",
    fontSize: 13,
  },

  menuButtonActive: {
    background: "#0f766e",
    color: "#fff",
    fontWeight: 700,
  },

  menuIcon: {
    width: 24,
    textAlign: "center",
    fontSize: 17,
  },

  logoutButton: {
    border: "1px solid #334155",
    background: "transparent",
    color: "#fca5a5",
    padding: "11px 12px",
    borderRadius: 10,
    cursor: "pointer",
    textAlign: "left",
    fontSize: 13,
  },

  main: {
    flex: 1,
    marginLeft: 260,
    minWidth: 0,
  },

  header: {
    minHeight: 78,
    background: "#fff",
    borderBottom: "1px solid #e2e8f0",
    padding: "14px 25px",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 15,
    boxSizing: "border-box",
  },

  pageTitle: {
    margin: 0,
    fontSize: 22,
    fontWeight: 800,
  },

  pageSubtitle: {
    margin: "4px 0 0",
    fontSize: 12,
    color: "#64748b",
  },

  headerRight: {
    display: "flex",
    alignItems: "center",
  },

  statusBadge: {
    display: "flex",
    alignItems: "center",
    gap: 7,
    padding: "7px 11px",
    borderRadius: 20,
    background: "#ecfdf5",
    color: "#047857",
    fontSize: 11,
    fontWeight: 700,
  },

  statusDot: {
    width: 7,
    height: 7,
    borderRadius: "50%",
    background: "#10b981",
  },

  mobileMenuButton: {
    display: "none",
    border: "none",
    background: "#f1f5f9",
    borderRadius: 9,
    padding: "8px 11px",
    fontSize: 18,
    cursor: "pointer",
  },

  content: {
    padding: 25,
    maxWidth: 1500,
    margin: "0 auto",
    width: "100%",
    boxSizing: "border-box",
  },

  welcomeCard: {
    background:
      "linear-gradient(135deg, #0f766e 0%, #115e59 100%)",
    color: "#fff",
    borderRadius: 20,
    padding: 25,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 20,
    marginBottom: 22,
  },

  welcomeSmall: {
    fontSize: 10,
    letterSpacing: 1.2,
    opacity: 0.8,
    fontWeight: 800,
  },

  welcomeTitle: {
    margin: "7px 0",
    fontSize: 24,
  },

  welcomeText: {
    margin: 0,
    fontSize: 13,
    opacity: 0.9,
  },

  slotBadge: {
    padding: "10px 13px",
    borderRadius: 12,
    background: "rgba(255,255,255,0.15)",
    fontSize: 11,
    fontWeight: 800,
    whiteSpace: "nowrap",
  },

  statsGrid: {
    display: "grid",
    gridTemplateColumns:
      "repeat(auto-fit, minmax(190px, 1fr))",
    gap: 14,
    marginBottom: 28,
  },

  statCard: {
    background: "#fff",
    border: "1px solid #e2e8f0",
    borderRadius: 16,
    padding: 18,
    display: "flex",
    alignItems: "center",
    gap: 13,
    boxShadow: "0 2px 8px rgba(15,23,42,0.04)",
  },

  statIcon: {
    width: 43,
    height: 43,
    borderRadius: 12,
    background: "#f1f5f9",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: 21,
    flexShrink: 0,
  },

  statTitle: {
    color: "#64748b",
    fontSize: 11,
    marginBottom: 4,
  },

  statValue: {
    fontSize: 18,
    fontWeight: 800,
    overflow: "hidden",
    textOverflow: "ellipsis",
  },

  sectionTitle: {
    fontSize: 17,
    fontWeight: 800,
    marginBottom: 13,
  },

  moduleGrid: {
    display: "grid",
    gridTemplateColumns:
      "repeat(auto-fit, minmax(240px, 1fr))",
    gap: 13,
  },

  moduleCard: {
    border: "1px solid #e2e8f0",
    background: "#fff",
    borderRadius: 15,
    padding: 16,
    display: "flex",
    alignItems: "center",
    gap: 13,
    textAlign: "left",
    cursor: "pointer",
    color: "#0f172a",
    boxShadow: "0 2px 7px rgba(15,23,42,0.03)",
  },

  moduleIcon: {
    width: 42,
    height: 42,
    borderRadius: 11,
    background: "#f1f5f9",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: 20,
    flexShrink: 0,
  },

  arrow: {
    marginLeft: "auto",
    fontSize: 24,
    color: "#94a3b8",
  },

  securityNotice: {
    marginTop: 24,
    background: "#fff",
    border: "1px solid #dbeafe",
    borderRadius: 16,
    padding: 17,
    display: "flex",
    gap: 13,
    alignItems: "flex-start",
  },

  securityIcon: {
    fontSize: 22,
  },

  placeholder: {
    minHeight: 450,
    background: "#fff",
    border: "1px solid #e2e8f0",
    borderRadius: 20,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    textAlign: "center",
    padding: 30,
  },

  placeholderIcon: {
    fontSize: 55,
    marginBottom: 8,
  },

  backButton: {
    marginTop: 12,
    border: "none",
    background: "#0f766e",
    color: "#fff",
    padding: "11px 16px",
    borderRadius: 10,
    cursor: "pointer",
    fontWeight: 700,
  },

  /* OFFICER PAGE */

  officerPage: {
    display: "grid",
    gap: 20,
    width: "100%",
  },

  officerLoading: {
    minHeight: 300,
    display: "flex",
    flexDirection: "column",
    justifyContent: "center",
    alignItems: "center",
    background: "#fff",
    borderRadius: 16,
  },

  officerHeading: {
    margin: "0 0 5px",
    fontSize: 22,
    fontWeight: 800,
  },

  officerSubtitle: {
    margin: "5px 0 0",
    color: "#64748b",
    fontSize: 13,
  },

  officerCard: {
    background: "#fff",
    border: "1px solid #e2e8f0",
    borderRadius: 16,
    padding: 20,
    boxShadow: "0 2px 8px rgba(15,23,42,0.03)",
  },

  officerCardTitle: {
    fontSize: 17,
    margin: "0 0 16px",
    fontWeight: 800,
  },

  officerLabel: {
    display: "block",
    fontSize: 13,
    fontWeight: 700,
    marginBottom: 7,
    marginTop: 14,
  },

  officerInput: {
    display: "block",
    width: "100%",
    padding: 12,
    border: "1px solid #cbd5e1",
    borderRadius: 9,
    background: "#fff",
    color: "#0f172a",
    boxSizing: "border-box",
    fontSize: 14,
  },

  officerFormActions: {
    display: "flex",
    gap: 10,
    flexWrap: "wrap",
    marginTop: 18,
  },

  officerPrimaryButton: {
    background: "#0f766e",
    color: "#fff",
    border: "none",
    padding: "11px 16px",
    borderRadius: 9,
    cursor: "pointer",
    fontWeight: 700,
  },

  officerSecondaryButton: {
    background: "#e2e8f0",
    color: "#0f172a",
    border: "none",
    padding: "10px 14px",
    borderRadius: 9,
    cursor: "pointer",
    fontWeight: 600,
  },

  officerMessage: {
    padding: 13,
    borderRadius: 10,
    fontSize: 13,
    lineHeight: 1.5,
  },

  officerMessageSuccess: {
    background: "#ecfdf5",
    color: "#047857",
    border: "1px solid #a7f3d0",
  },

  officerMessageError: {
    background: "#fef2f2",
    color: "#b91c1c",
    border: "1px solid #fecaca",
  },

  officerListHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    flexWrap: "wrap",
    marginBottom: 10,
  },

  officerRow: {
    borderBottom: "1px solid #e2e8f0",
    padding: "16px 0",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    flexWrap: "wrap",
  },

  officerDetails: {
    minWidth: 0,
  },

  officerPosition: {
    display: "block",
    fontSize: 14,
    color: "#0f172a",
  },

  officerMemberName: {
    fontSize: 13,
    color: "#334155",
    marginTop: 5,
  },

  officerHint: {
    fontSize: 12,
    color: "#64748b",
    marginTop: 4,
  },

  officerActions: {
    display: "flex",
    gap: 8,
    flexWrap: "wrap",
  },

  officerChangeButton: {
    background: "#e0f2fe",
    color: "#075985",
    border: "none",
    padding: "8px 12px",
    borderRadius: 8,
    cursor: "pointer",
    fontWeight: 700,
  },

  officerRemoveButton: {
    background: "#fee2e2",
    color: "#b91c1c",
    border: "none",
    padding: "8px 12px",
    borderRadius: 8,
    cursor: "pointer",
    fontWeight: 700,
  },

  officerVacant: {
    color: "#94a3b8",
    fontSize: 12,
    fontWeight: 700,
  },

  officerSecurityNotice: {
    background: "#eff6ff",
    border: "1px solid #bfdbfe",
    borderRadius: 12,
    padding: 16,
    color: "#1e40af",
    fontSize: 13,
  },
};