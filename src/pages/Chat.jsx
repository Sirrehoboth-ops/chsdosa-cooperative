import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "../lib/supabase";

function Chat() {
  const [searchParams] = useSearchParams();
  const requestedMemberId = searchParams.get("member");

  const [myId, setMyId] = useState(null);
  const [members, setMembers] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [selectedConversation, setSelectedConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [messageText, setMessageText] = useState("");

  const [search, setSearch] = useState("");
  const [searchResult, setSearchResult] = useState(null);
  const [searching, setSearching] = useState(false);

  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [requesting, setRequesting] = useState(null);
  const [responding, setResponding] = useState(null);
  const [notice, setNotice] = useState("");

  const bottomRef = useRef(null);

  const selectedPeer = selectedConversation
    ? members.find(
        (member) =>
          member.id ===
          (selectedConversation.user_one === myId
            ? selectedConversation.user_two
            : selectedConversation.user_one)
      )
    : null;

  const incomingRequests = conversations.filter(
    (c) => c.status === "pending" && c.requested_by !== myId
  );

  const outgoingRequests = conversations.filter(
    (c) => c.status === "pending" && c.requested_by === myId
  );

  const acceptedConversations = conversations.filter(
    (c) => c.status === "accepted"
  );

  // Load members visible under existing RLS policies.
  const loadMembers = useCallback(async (userId) => {
    const { data, error } = await supabase
      .from("members")
      .select("id, full_name, regime, avatar_url, member_number")
      .neq("id", userId);

    if (error) {
      console.error("Members error:", error);
      setNotice("Unable to load member information.");
      return;
    }

    setMembers(data || []);
  }, []);

  // Load conversations.
  const loadConversations = useCallback(async (userId) => {
    const { data, error } = await supabase
      .from("conversations")
      .select("*")
      .or(`user_one.eq.${userId},user_two.eq.${userId}`)
      .order("updated_at", { ascending: false });

    if (error) {
      console.error("Conversations error:", error);
      setNotice("Unable to load your conversations.");
      return [];
    }

    const rows = data || [];
    setConversations(rows);
    return rows;
  }, []);

  // Load messages.
  const loadMessages = useCallback(async (conversationId) => {
    const { data, error } = await supabase
      .from("messages")
      .select("*")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true });

    if (error) {
      console.error("Messages error:", error);
      setNotice("Unable to load messages.");
      return;
    }

    setMessages(data || []);
  }, []);

  // Initialise chat.
  useEffect(() => {
    let active = true;

    async function initialise() {
      setLoading(true);

      const { data, error } = await supabase.auth.getUser();

      if (!active) return;

      if (error || !data?.user) {
        setNotice("Please log in to use CHSDOSA Chat.");
        setLoading(false);
        return;
      }

      const userId = data.user.id;
      setMyId(userId);

      await Promise.all([
        loadMembers(userId),
        loadConversations(userId),
      ]);

      if (active) setLoading(false);
    }

    initialise();

    return () => {
      active = false;
    };
  }, [loadMembers, loadConversations]);

  // Load profiles of conversation partners.
  // This also retrieves cross-regime profiles through the secure RPC.
  useEffect(() => {
    if (!myId || conversations.length === 0) return;

    const otherMemberIds = [
      ...new Set(
        conversations
          .map((conversation) =>
            conversation.user_one === myId
              ? conversation.user_two
              : conversation.user_one
          )
          .filter(Boolean)
      ),
    ];

    const missingIds = otherMemberIds.filter(
      (id) => !members.some((member) => member.id === id)
    );

    if (missingIds.length === 0) return;

    let active = true;

    async function loadChatProfiles() {
      const results = await Promise.all(
        missingIds.map((memberId) =>
          supabase.rpc("get_chat_member_profile", {
            target_member_id: memberId,
          })
        )
      );

      if (!active) return;

      const profiles = [];

      results.forEach(({ data, error }) => {
        if (error) {
          console.error("Chat profile lookup error:", error);
          return;
        }

        const profile = Array.isArray(data) ? data[0] : null;

        if (profile) profiles.push(profile);
      });

      if (profiles.length > 0) {
        setMembers((previous) => {
          const updated = [...previous];

          profiles.forEach((profile) => {
            const index = updated.findIndex(
              (member) => member.id === profile.id
            );

            if (index >= 0) {
              updated[index] = { ...updated[index], ...profile };
            } else {
              updated.push(profile);
            }
          });

          return updated;
        });
      }
    }

    loadChatProfiles();

    return () => {
      active = false;
    };
  }, [myId, conversations, members]);

  // Live conversation updates.
  useEffect(() => {
    if (!myId) return;

    const channel = supabase
      .channel(`chsdosa-conversations-${myId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "conversations",
        },
        () => loadConversations(myId)
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [myId, loadConversations]);

  // Live message updates.
  useEffect(() => {
    if (!selectedConversation?.id) {
      setMessages([]);
      return;
    }

    const conversationId = selectedConversation.id;

    loadMessages(conversationId);

    const channel = supabase
      .channel(`chsdosa-messages-${conversationId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          setMessages((previous) => {
            if (previous.some((m) => m.id === payload.new.id)) {
              return previous;
            }

            return [...previous, payload.new];
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [selectedConversation?.id, loadMessages]);

  // Scroll to latest message.
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Open requested member conversation.
  useEffect(() => {
    if (!requestedMemberId || !myId) return;

    const existing = conversations.find(
      (c) =>
        c.status === "accepted" &&
        [c.user_one, c.user_two].includes(requestedMemberId)
    );

    if (existing) setSelectedConversation(existing);
  }, [requestedMemberId, myId, conversations]);

  // Search by membership number only.
  async function searchMemberByNumber(event) {
    event.preventDefault();

    const memberNumber = search.trim().toUpperCase();

    setNotice("");
    setSearchResult(null);

    if (!memberNumber) {
      setNotice("Please enter a membership number.");
      return;
    }

    if (!/^CHS-\d+$/i.test(memberNumber)) {
      setNotice("Enter a valid membership number, e.g. CHS-108098.");
      return;
    }

    setSearching(true);

    try {
      const { data, error } = await supabase.rpc(
        "search_chat_member_by_number",
        {
          search_member_number: memberNumber,
        }
      );

      if (error) throw error;

      const foundMember = Array.isArray(data) ? data[0] : null;

      if (!foundMember) {
        setNotice(
          "No active and approved member found with that membership number."
        );
        return;
      }

      setSearchResult(foundMember);

      setMembers((previous) => {
        const exists = previous.some(
          (member) => member.id === foundMember.id
        );

        if (exists) {
          return previous.map((member) =>
            member.id === foundMember.id
              ? { ...member, ...foundMember }
              : member
          );
        }

        return [...previous, foundMember];
      });
    } catch (error) {
      console.error("Member search error:", error);
      setNotice(
        error.message || "Unable to search for this member."
      );
    } finally {
      setSearching(false);
    }
  }

  // Send connection request.
  async function sendChatRequest(memberId) {
    setNotice("");
    setRequesting(memberId);

    try {
      const { error } = await supabase.rpc(
        "request_direct_conversation",
        { target_member_id: memberId }
      );

      if (error) throw error;

      await loadConversations(myId);
      setNotice("Your chat request has been sent.");
    } catch (error) {
      console.error("Chat request error:", error);
      setNotice(error.message || "Unable to send chat request.");
    } finally {
      setRequesting(null);
    }
  }

  // Accept or decline connection request.
  async function respondToRequest(conversationId, decision) {
    setNotice("");
    setResponding(conversationId);

    const correctDecision =
      decision === "accept" || decision === "accepted"
        ? "accepted"
        : decision === "reject" || decision === "rejected"
        ? "rejected"
        : null;

    if (!correctDecision) {
      setNotice("Invalid response.");
      setResponding(null);
      return;
    }

    try {
      const { data, error } = await supabase.rpc(
        "respond_to_chat_request",
        {
          conversation_uuid: conversationId,
          decision: correctDecision,
        }
      );

      if (error) throw error;

      if (data !== true) {
        throw new Error("The chat request response was not confirmed.");
      }

      const updated = await loadConversations(myId);

      if (correctDecision === "accepted") {
        const accepted = updated.find(
          (item) => item.id === conversationId
        );

        if (accepted) {
          setSelectedConversation(accepted);
          setNotice("Chat request accepted. You can now chat.");
        } else {
          setNotice(
            "Request accepted, but the conversation could not be refreshed. Please refresh the page."
          );
        }
      } else {
        if (selectedConversation?.id === conversationId) {
          setSelectedConversation(null);
        }

        setNotice("Chat request declined.");
      }
    } catch (error) {
      console.error("Chat response error:", error);
      setNotice(error.message || "Unable to process chat request.");
    } finally {
      setResponding(null);
    }
  }

  // Send message.
  async function sendMessage(event) {
    event.preventDefault();

    const content = messageText.trim();

    if (
      !content ||
      !selectedConversation ||
      selectedConversation.status !== "accepted" ||
      sending
    ) {
      return;
    }

    setSending(true);

    try {
      const { data, error } = await supabase
        .from("messages")
        .insert({
          conversation_id: selectedConversation.id,
          sender_id: myId,
          content,
        })
        .select()
        .single();

      if (error) throw error;

      setMessages((previous) => {
        if (previous.some((item) => item.id === data.id)) {
          return previous;
        }

        return [...previous, data];
      });

      setMessageText("");
    } catch (error) {
      console.error("Send message error:", error);
      setNotice(error.message || "Message could not be sent.");
    } finally {
      setSending(false);
    }
  }

  function getOtherMember(conversation) {
    const otherId =
      conversation.user_one === myId
        ? conversation.user_two
        : conversation.user_one;

    return members.find((member) => member.id === otherId);
  }

  function formatTime(value) {
    return new Date(value).toLocaleString([], {
      hour: "2-digit",
      minute: "2-digit",
      day: "numeric",
      month: "short",
    });
  }

  const existingSearchConversation = searchResult
    ? conversations.find(
        (conversation) =>
          [conversation.user_one, conversation.user_two].includes(
            searchResult.id
          )
      )
    : null;

  const alreadySent =
    existingSearchConversation?.status === "pending" &&
    existingSearchConversation.requested_by === myId;

  const alreadyReceived =
    existingSearchConversation?.status === "pending" &&
    existingSearchConversation.requested_by !== myId;

  const alreadyAccepted =
    existingSearchConversation?.status === "accepted";

  if (loading) {
    return <div style={styles.center}>Loading CHSDOSA Chat...</div>;
  }

  if (!myId) {
    return (
      <div style={styles.center}>
        {notice || "Please log in to continue."}
      </div>
    );
  }

  return (
    <div style={styles.page}>
      <style>{`
        .chsdosa-chat-layout {
          display: grid;
          grid-template-columns: minmax(260px, 350px) minmax(0, 1fr);
          gap: 14px;
          padding: 14px;
          max-width: 1250px;
          margin: auto;
          align-items: start;
        }

        .chsdosa-chat-sidebar,
        .chsdosa-chat-main {
          min-width: 0;
        }

        .chsdosa-search-result {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 8px;
          padding: 12px 4px;
          border-bottom: 1px solid #edf0f4;
        }

        .chsdosa-chat-search {
          width: 100%;
          box-sizing: border-box;
          padding: 12px;
          border: 1px solid #dce3eb;
          border-radius: 10px;
          margin: 12px 0;
          font-size: 14px;
          text-transform: uppercase;
        }

        @media (max-width: 700px) {
          .chsdosa-chat-layout {
            grid-template-columns: minmax(0, 1fr);
            padding: 9px;
            gap: 12px;
          }

          .chsdosa-chat-sidebar,
          .chsdosa-chat-main {
            width: 100%;
            box-sizing: border-box;
          }

          .chsdosa-chat-main {
            min-height: 350px !important;
          }

          .chsdosa-search-result {
            flex-wrap: wrap;
          }

          .chsdosa-chat-messages {
            height: 350px !important;
          }
        }
      `}</style>

      <header style={styles.header}>
        <button
          style={styles.backButton}
          onClick={() => window.history.back()}
        >
          ←
        </button>

        <div>
          <h2 style={styles.headerTitle}>CHSDOSA Chat</h2>
          <p style={styles.headerSubtitle}>
            Connect with fellow members
          </p>
        </div>
      </header>

      {notice && (
        <div style={styles.notice}>
          <span>{notice}</span>
          <button
            onClick={() => setNotice("")}
            style={styles.closeNotice}
          >
            ×
          </button>
        </div>
      )}

      <div className="chsdosa-chat-layout">
        <section
          style={styles.sidebar}
          className="chsdosa-chat-sidebar"
        >
          <h3 style={styles.sectionTitle}>
            Connection Requests ({incomingRequests.length})
          </h3>

          {incomingRequests.length === 0 && (
            <p style={styles.muted}>No incoming requests.</p>
          )}

          {incomingRequests.map((conversation) => {
            const member = getOtherMember(conversation);
            const busy = responding === conversation.id;

            return (
              <div key={conversation.id} style={styles.requestCard}>
                <div style={styles.requestMember}>
                  <div style={styles.avatar}>
                    {member?.avatar_url ? (
                      <img
                        src={member.avatar_url}
                        alt=""
                        style={styles.avatarImage}
                      />
                    ) : (
                      (member?.full_name || "M").charAt(0).toUpperCase()
                    )}
                  </div>
                  <strong>
                    {member?.full_name || "CHSDOSA Member"}
                  </strong>
                </div>

                <p style={styles.smallText}>
                  Wants to connect with you.
                </p>

                <div style={styles.actionRow}>
                  <button
                    style={styles.acceptButton}
                    disabled={busy}
                    onClick={() =>
                      respondToRequest(conversation.id, "accepted")
                    }
                  >
                    {busy ? "Please wait..." : "Accept"}
                  </button>

                  <button
                    style={styles.declineButton}
                    disabled={busy}
                    onClick={() =>
                      respondToRequest(conversation.id, "rejected")
                    }
                  >
                    Decline
                  </button>
                </div>
              </div>
            );
          })}

          <h3 style={styles.sectionTitle}>
            Your Conversations ({acceptedConversations.length})
          </h3>

          {acceptedConversations.length === 0 && (
            <p style={styles.muted}>
              No active conversations yet.
            </p>
          )}

          {acceptedConversations.map((conversation) => {
            const member = getOtherMember(conversation);
            const active =
              selectedConversation?.id === conversation.id;

            return (
              <button
                key={conversation.id}
                style={{
                  ...styles.memberButton,
                  ...(active ? styles.activeMember : {}),
                }}
                onClick={() => setSelectedConversation(conversation)}
              >
                <div style={styles.avatar}>
                  {member?.avatar_url ? (
                    <img
                      src={member.avatar_url}
                      alt=""
                      style={styles.avatarImage}
                    />
                  ) : (
                    (member?.full_name || "M").charAt(0).toUpperCase()
                  )}
                </div>

                <div style={styles.memberInfo}>
                  <strong>
                    {member?.full_name || "CHSDOSA Member"}
                  </strong>
                  <span>Tap to open conversation</span>
                </div>
              </button>
            );
          })}

          <h3 style={styles.sectionTitle}>
            Sent Requests ({outgoingRequests.length})
          </h3>

          {outgoingRequests.length === 0 && (
            <p style={styles.muted}>
              You have no pending requests.
            </p>
          )}

          {outgoingRequests.map((conversation) => {
            const member = getOtherMember(conversation);

            return (
              <div key={conversation.id} style={styles.pendingCard}>
                <div style={styles.requestMember}>
                  <div style={styles.avatar}>
                    {member?.avatar_url ? (
                      <img
                        src={member.avatar_url}
                        alt=""
                        style={styles.avatarImage}
                      />
                    ) : (
                      (member?.full_name || "M").charAt(0).toUpperCase()
                    )}
                  </div>
                  <strong>
                    {member?.full_name || "CHSDOSA Member"}
                  </strong>
                </div>
                <span style={styles.pendingText}>
                  Waiting for acceptance
                </span>
              </div>
            );
          })}

          <div style={styles.connectSection}>
            <h3 style={styles.connectTitle}>
              👥 Connect with Members
            </h3>

            <p style={styles.smallText}>
              Enter a CHSDOSA membership number to find a registered member.
            </p>

            <form onSubmit={searchMemberByNumber}>
              <input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value.toUpperCase());
                  setSearchResult(null);
                  setNotice("");
                }}
                placeholder="Enter ID e.g. CHS-108098"
                className="chsdosa-chat-search"
                autoComplete="off"
                maxLength={30}
              />

              <button
                type="submit"
                style={styles.searchButton}
                disabled={searching || !search.trim()}
              >
                {searching ? "Searching..." : "Search Member"}
              </button>
            </form>

            {searchResult && (
              <div className="chsdosa-search-result">
                <div style={styles.searchMemberInfo}>
                  <div style={styles.searchProfile}>
                    <div style={styles.searchAvatar}>
                      {searchResult.avatar_url ? (
                        <img
                          src={searchResult.avatar_url}
                          alt={searchResult.full_name || "Member"}
                          style={styles.avatarImage}
                        />
                      ) : (
                        (searchResult.full_name || "M")
                          .charAt(0)
                          .toUpperCase()
                      )}
                    </div>

                    <div>
                      <strong>{searchResult.full_name}</strong>


                      <p style={styles.smallText}>
                        {searchResult.regime || "CHSDOSA Member"}
                      </p>
                    </div>
                  </div>
                </div>

                {alreadyAccepted ? (
                  <button
                    style={styles.openButton}
                    onClick={() =>
                      setSelectedConversation(existingSearchConversation)
                    }
                  >
                    Open Chat
                  </button>
                ) : alreadySent ? (
                  <span style={styles.pendingText}>
                    Request sent
                  </span>
                ) : alreadyReceived ? (
                  <button
                    style={styles.openButton}
                    onClick={() =>
                      setNotice(
                        "This member has already requested to connect. Accept their request above."
                      )
                    }
                  >
                    View Request
                  </button>
                ) : (
                  <button
                    style={styles.requestButton}
                    disabled={requesting === searchResult.id}
                    onClick={() =>
                      sendChatRequest(searchResult.id)
                    }
                  >
                    {requesting === searchResult.id
                      ? "Sending..."
                      : "Connect"}
                  </button>
                )}
              </div>
            )}
          </div>
        </section>

        <section
          style={styles.main}
          className="chsdosa-chat-main"
        >
          {selectedConversation &&
          selectedConversation.status === "accepted" ? (
            <>
              <div style={styles.chatHeader}>
                <div style={styles.chatProfile}>
                  <div style={styles.chatAvatar}>
                    {selectedPeer?.avatar_url ? (
                      <img
                        src={selectedPeer.avatar_url}
                        alt={selectedPeer.full_name || "Member"}
                        style={styles.avatarImage}
                      />
                    ) : (
                      (selectedPeer?.full_name || "M")
                        .charAt(0)
                        .toUpperCase()
                    )}
                  </div>

                  <div>
                    <strong>
                      {selectedPeer?.full_name || "CHSDOSA Member"}
                    </strong>

                    <p style={styles.smallText}>
                      {selectedPeer?.regime || "CHSDOSA Member"}
                    </p>
                  </div>
                </div>

                <div style={styles.callButtons}>
                  <button
                    style={styles.callButton}
                    disabled
                    title="Audio calling is not yet activated"
                  >
                    📞
                  </button>

                  <button
                    style={styles.callButton}
                    disabled
                    title="Video calling is not yet activated"
                  >
                    📹
                  </button>
                </div>
              </div>

              <div
                style={styles.messages}
                className="chsdosa-chat-messages"
              >
                {messages.length === 0 && (
                  <p style={styles.emptyMessages}>
                    Your conversation starts here. Send a message!
                  </p>
                )}

                {messages.map((message) => {
                  const mine = message.sender_id === myId;

                  return (
                    <div
                      key={message.id}
                      style={{
                        ...styles.messageRow,
                        justifyContent: mine
                          ? "flex-end"
                          : "flex-start",
                      }}
                    >
                      <div
                        style={{
                          ...styles.messageBubble,
                          ...(mine
                            ? styles.myMessage
                            : styles.theirMessage),
                        }}
                      >
                        <p style={styles.messageContent}>
                          {message.content}
                        </p>

                        <span style={styles.messageTime}>
                          {formatTime(message.created_at)}
                          {mine && message.read_at ? " ✓✓" : ""}
                        </span>
                      </div>
                    </div>
                  );
                })}

                <div ref={bottomRef} />
              </div>

              <form style={styles.composer} onSubmit={sendMessage}>
                <input
                  value={messageText}
                  onChange={(event) =>
                    setMessageText(event.target.value)
                  }
                  placeholder="Write a message..."
                  style={styles.messageInput}
                  maxLength={5000}
                />

                <button
                  type="submit"
                  disabled={sending || !messageText.trim()}
                  style={styles.sendButton}
                >
                  {sending ? "..." : "Send"}
                </button>
              </form>
            </>
          ) : (
            <div style={styles.emptyPanel}>
              <div style={styles.chatIcon}>💬</div>

              <h2>Welcome to CHSDOSA Chat</h2>

              <p>
                Connect with fellow members using their membership number.
              </p>

              <p style={styles.smallText}>
                Once your connection request is accepted,
                you can exchange messages.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

const styles = {
  page: {
    minHeight: "100vh",
    background: "#f3f6fa",
    color: "#172b45",
    fontFamily: "Arial, sans-serif",
  },

  center: {
    minHeight: "100vh",
    display: "grid",
    placeItems: "center",
    fontFamily: "Arial, sans-serif",
  },

  header: {
    background: "#173b63",
    color: "#fff",
    padding: "16px",
    display: "flex",
    alignItems: "center",
    gap: "14px",
  },

  backButton: {
    background: "transparent",
    border: "none",
    color: "#fff",
    fontSize: "26px",
    cursor: "pointer",
  },

  headerTitle: {
    margin: 0,
    fontSize: "20px",
  },

  headerSubtitle: {
    margin: "4px 0 0",
    fontSize: "12px",
    opacity: 0.8,
  },

  notice: {
    margin: "12px",
    padding: "12px",
    background: "#fff4d6",
    color: "#79520c",
    borderRadius: "10px",
    display: "flex",
    justifyContent: "space-between",
    gap: "10px",
  },

  closeNotice: {
    border: 0,
    background: "transparent",
    fontSize: "20px",
    cursor: "pointer",
  },

  sidebar: {
    background: "#fff",
    borderRadius: "14px",
    padding: "14px",
    boxShadow: "0 3px 12px rgba(0,0,0,0.05)",
  },

  sectionTitle: {
    fontSize: "14px",
    margin: "15px 0 10px",
    color: "#173b63",
  },

  muted: {
    color: "#8491a0",
    fontSize: "13px",
  },

  requestCard: {
    padding: "12px",
    background: "#f5f8fc",
    borderRadius: "10px",
    marginBottom: "9px",
  },

  requestMember: {
    display: "flex",
    alignItems: "center",
    gap: "9px",
    fontSize: "13px",
  },

  smallText: {
    color: "#8290a0",
    fontSize: "12px",
    margin: "4px 0",
  },

  actionRow: {
    display: "flex",
    gap: "8px",
    marginTop: "9px",
  },

  acceptButton: {
    background: "#16834b",
    color: "#fff",
    border: 0,
    padding: "8px 12px",
    borderRadius: "7px",
    cursor: "pointer",
  },

  declineButton: {
    background: "#fce8e8",
    color: "#b42318",
    border: 0,
    padding: "8px 12px",
    borderRadius: "7px",
    cursor: "pointer",
  },

  memberButton: {
    display: "flex",
    width: "100%",
    alignItems: "center",
    gap: "10px",
    padding: "10px",
    border: 0,
    background: "#fff",
    borderRadius: "9px",
    textAlign: "left",
    cursor: "pointer",
  },

  activeMember: {
    background: "#e9f1fa",
  },

  avatar: {
    width: "40px",
    height: "40px",
    minWidth: "40px",
    borderRadius: "50%",
    background: "#dce8f5",
    display: "grid",
    placeItems: "center",
    overflow: "hidden",
    fontWeight: "bold",
  },

  avatarImage: {
    width: "100%",
    height: "100%",
    objectFit: "cover",
  },

  memberInfo: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    fontSize: "13px",
    minWidth: 0,
  },

  pendingCard: {
    padding: "10px",
    borderBottom: "1px solid #edf0f4",
    display: "flex",
    flexDirection: "column",
    gap: "5px",
    fontSize: "13px",
  },

  pendingText: {
    color: "#a36a0a",
    fontSize: "12px",
  },

  connectSection: {
    marginTop: "22px",
    padding: "14px",
    background: "#f5f8fc",
    borderRadius: "12px",
    border: "1px solid #e5ebf2",
  },

  connectTitle: {
    fontSize: "16px",
    color: "#173b63",
    margin: "0 0 8px",
  },

  searchMemberInfo: {
    minWidth: 0,
    overflowWrap: "anywhere",
    fontSize: "13px",
  },

  searchProfile: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
  },

  searchAvatar: {
    width: "48px",
    height: "48px",
    minWidth: "48px",
    borderRadius: "50%",
    background: "#dce8f5",
    display: "grid",
    placeItems: "center",
    overflow: "hidden",
    fontWeight: "bold",
    fontSize: "18px",
  },

  searchButton: {
    width: "100%",
    background: "#173b63",
    color: "#fff",
    border: 0,
    borderRadius: "8px",
    padding: "11px",
    cursor: "pointer",
    fontSize: "13px",
  },

  requestButton: {
    background: "#173b63",
    color: "#fff",
    border: 0,
    borderRadius: "8px",
    padding: "9px 12px",
    cursor: "pointer",
    fontSize: "12px",
    flexShrink: 0,
  },

  openButton: {
    background: "#e5f3eb",
    color: "#16834b",
    border: 0,
    borderRadius: "8px",
    padding: "9px 12px",
    cursor: "pointer",
    flexShrink: 0,
  },

  main: {
    minHeight: "550px",
    background: "#fff",
    borderRadius: "14px",
    boxShadow: "0 3px 12px rgba(0,0,0,0.05)",
    overflow: "hidden",
  },

  chatHeader: {
    padding: "15px",
    borderBottom: "1px solid #edf0f4",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "10px",
  },

  chatProfile: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    minWidth: 0,
  },

  chatAvatar: {
    width: "48px",
    height: "48px",
    minWidth: "48px",
    borderRadius: "50%",
    background: "#dce8f5",
    display: "grid",
    placeItems: "center",
    overflow: "hidden",
    fontWeight: "bold",
    fontSize: "18px",
  },

  callButtons: {
    display: "flex",
    gap: "8px",
    flexShrink: 0,
  },

  callButton: {
    background: "#e9f1fa",
    border: 0,
    borderRadius: "50%",
    width: "40px",
    height: "40px",
    fontSize: "17px",
    opacity: 0.5,
    cursor: "not-allowed",
  },

  messages: {
    height: "390px",
    overflowY: "auto",
    padding: "15px",
    background: "#f8fafc",
  },

  emptyMessages: {
    textAlign: "center",
    color: "#8491a0",
    marginTop: "100px",
    fontSize: "13px",
  },

  messageRow: {
    display: "flex",
    marginBottom: "12px",
  },

  messageBubble: {
    maxWidth: "80%",
    padding: "10px 12px",
    borderRadius: "13px",
  },

  myMessage: {
    background: "#173b63",
    color: "#fff",
    borderBottomRightRadius: "3px",
  },

  theirMessage: {
    background: "#e9eef4",
    color: "#24364b",
    borderBottomLeftRadius: "3px",
  },

  messageContent: {
    margin: 0,
    fontSize: "14px",
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  },

  messageTime: {
    display: "block",
    textAlign: "right",
    fontSize: "10px",
    opacity: 0.7,
    marginTop: "5px",
  },

  composer: {
    display: "flex",
    gap: "8px",
    padding: "12px",
    borderTop: "1px solid #edf0f4",
  },

  messageInput: {
    flex: 1,
    minWidth: 0,
    padding: "12px",
    border: "1px solid #dce3eb",
    borderRadius: "10px",
    outline: "none",
  },

  sendButton: {
    padding: "0 18px",
    background: "#173b63",
    color: "#fff",
    border: 0,
    borderRadius: "10px",
    cursor: "pointer",
  },

  emptyPanel: {
    padding: "45px 18px",
    textAlign: "center",
  },

  chatIcon: {
    fontSize: "45px",
  },
};

export default Chat;