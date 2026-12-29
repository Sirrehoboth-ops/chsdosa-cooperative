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
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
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
    (conversation) =>
      conversation.status === "pending" &&
      conversation.requested_by !== myId
  );

  const outgoingRequests = conversations.filter(
    (conversation) =>
      conversation.status === "pending" &&
      conversation.requested_by === myId
  );

  const acceptedConversations = conversations.filter(
    (conversation) => conversation.status === "accepted"
  );

  const loadMembers = useCallback(async (userId) => {
    const { data, error } = await supabase
      .from("members")
      .select("id, full_name, regime, avatar_url")
      .neq("id", userId)
      .order("full_name");

    if (error) {
      console.error("Members error:", error);
      return;
    }

    setMembers(data || []);
  }, []);

  const loadConversations = useCallback(async (userId) => {
    const { data, error } = await supabase
      .from("conversations")
      .select("*")
      .or(`user_one.eq.${userId},user_two.eq.${userId}`)
      .order("updated_at", { ascending: false });

    if (error) {
      console.error("Conversations error:", error);
      setNotice("Unable to load your conversations.");
      return;
    }

    setConversations(data || []);
  }, []);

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

  useEffect(() => {
    if (!selectedConversation) {
      setMessages([]);
      return;
    }

    loadMessages(selectedConversation.id);

    const channel = supabase
      .channel(`chsdosa-messages-${selectedConversation.id}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${selectedConversation.id}`,
        },
        (payload) => {
          setMessages((previous) => {
            if (
              previous.some(
                (message) => message.id === payload.new.id
              )
            ) {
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
  }, [selectedConversation, loadMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({
      behavior: "smooth",
    });
  }, [messages]);

  useEffect(() => {
    if (!requestedMemberId || !myId || !members.length) return;

    const existing = conversations.find(
      (conversation) =>
        conversation.status === "accepted" &&
        [conversation.user_one, conversation.user_two].includes(
          requestedMemberId
        )
    );

    if (existing) {
      setSelectedConversation(existing);
    }
  }, [requestedMemberId, myId, members, conversations]);

  async function sendChatRequest(memberId) {
    setNotice("");

    const { data, error } = await supabase.rpc(
      "request_direct_conversation",
      {
        target_member_id: memberId,
      }
    );

    if (error) {
      console.error(error);
      setNotice(error.message || "Unable to send chat request.");
      return;
    }

    await loadConversations(myId);

    const conversationId = Array.isArray(data) ? data[0] : data;

    const conversation = conversations.find(
      (item) => item.id === conversationId
    );

    if (conversation?.status === "accepted") {
      setSelectedConversation(conversation);
      setNotice("You already have an accepted chat.");
    } else {
      setNotice("Your chat request has been sent.");
    }
  }

  async function respondToRequest(conversationId, decision) {
    setNotice("");

    const { error } = await supabase.rpc(
      "respond_to_chat_request",
      {
        conversation_uuid: conversationId,
        decision,
      }
    );

    if (error) {
      console.error(error);
      setNotice(error.message || "Unable to process request.");
      return;
    }

    await loadConversations(myId);

    if (decision === "accept") {
      const accepted = conversations.find(
        (item) => item.id === conversationId
      );

      if (accepted) {
        setSelectedConversation({
          ...accepted,
          status: "accepted",
        });
      }

      setNotice("Chat request accepted. You can now chat.");
    } else {
      setSelectedConversation(null);
      setNotice("Chat request declined.");
    }
  }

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

    const { data, error } = await supabase
      .from("messages")
      .insert({
        conversation_id: selectedConversation.id,
        sender_id: myId,
        content,
      })
      .select()
      .single();

    if (error) {
      console.error(error);
      setNotice(error.message || "Message could not be sent.");
    } else {
      setMessages((previous) => {
        if (previous.some((item) => item.id === data.id)) {
          return previous;
        }

        return [...previous, data];
      });

      setMessageText("");
    }

    setSending(false);
  }

  const filteredMembers = members.filter((member) =>
    (member.full_name || "")
      .toLowerCase()
      .includes(search.toLowerCase())
  );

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

  if (loading) {
    return (
      <div style={styles.center}>
        Loading CHSDOSA Chat...
      </div>
    );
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
          {notice}
          <button
            onClick={() => setNotice("")}
            style={styles.closeNotice}
          >
            ×
          </button>
        </div>
      )}

      <div style={styles.layout}>
        <section style={styles.sidebar}>
          <h3 style={styles.sectionTitle}>
            Chat requests ({incomingRequests.length})
          </h3>

          {incomingRequests.length === 0 && (
            <p style={styles.muted}>
              No incoming requests.
            </p>
          )}

          {incomingRequests.map((conversation) => {
            const member = getOtherMember(conversation);

            return (
              <div key={conversation.id} style={styles.requestCard}>
                <strong>
                  {member?.full_name || "CHSDOSA Member"}
                </strong>

                <p style={styles.smallText}>
                  Wants to chat with you.
                </p>

                <div style={styles.actionRow}>
                  <button
                    style={styles.acceptButton}
                    onClick={() =>
                      respondToRequest(conversation.id, "accept")
                    }
                  >
                    Accept
                  </button>

                  <button
                    style={styles.declineButton}
                    onClick={() =>
                      respondToRequest(conversation.id, "reject")
                    }
                  >
                    Decline
                  </button>
                </div>
              </div>
            );
          })}

          <h3 style={styles.sectionTitle}>
            Your conversations
          </h3>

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
                  <span>Accepted chat</span>
                </div>
              </button>
            );
          })}

          <h3 style={styles.sectionTitle}>
            Sent requests ({outgoingRequests.length})
          </h3>

          {outgoingRequests.map((conversation) => {
            const member = getOtherMember(conversation);

            return (
              <div key={conversation.id} style={styles.pendingCard}>
                <strong>
                  {member?.full_name || "CHSDOSA Member"}
                </strong>
                <span style={styles.pendingText}>
                  Waiting for acceptance
                </span>
              </div>
            );
          })}
        </section>

        <section style={styles.main}>
          {selectedConversation &&
          selectedConversation.status === "accepted" ? (
            <>
              <div style={styles.chatHeader}>
                <div>
                  <strong>
                    {selectedPeer?.full_name || "CHSDOSA Member"}
                  </strong>
                  <p style={styles.smallText}>
                    {selectedPeer?.regime || "CHSDOSA Member"}
                  </p>
                </div>

                <div style={styles.callButtons}>
                  <button
                    style={styles.callButton}
                    disabled
                    title="Audio calling setup is the next development stage"
                  >
                    📞
                  </button>

                  <button
                    style={styles.callButton}
                    disabled
                    title="Video calling setup is the next development stage"
                  >
                    📹
                  </button>
                </div>
              </div>

              <div style={styles.messages}>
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
                        justifyContent: mine ? "flex-end" : "flex-start",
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
              <h2>Connect with CHSDOSA Members</h2>
              <p>
                Search for a member and send a chat request.
                You can exchange messages and make audio or video
                calls only after the member accepts your request.
              </p>

              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search members by name..."
                style={styles.searchInput}
              />

              <div style={styles.memberResults}>
                {filteredMembers.map((member) => {
                  const existing = conversations.find(
                    (conversation) =>
                      [conversation.user_one, conversation.user_two].includes(
                        member.id
                      )
                  );

                  const alreadySent =
                    existing?.status === "pending" &&
                    existing.requested_by === myId;

                  const alreadyReceived =
                    existing?.status === "pending" &&
                    existing.requested_by !== myId;

                  const alreadyAccepted =
                    existing?.status === "accepted";

                  return (
                    <div key={member.id} style={styles.searchResult}>
                      <div>
                        <strong>{member.full_name}</strong>
                        <p style={styles.smallText}>
                          {member.regime || "CHSDOSA Member"}
                        </p>
                      </div>

                      {alreadyAccepted ? (
                        <button
                          style={styles.openButton}
                          onClick={() =>
                            setSelectedConversation(existing)
                          }
                        >
                          Open
                        </button>
                      ) : alreadySent ? (
                        <span style={styles.pendingText}>
                          Request sent
                        </span>
                      ) : alreadyReceived ? (
                        <button
                          style={styles.openButton}
                          onClick={() => setNotice(
                            "This member has already sent you a request. Accept it above."
                          )}
                        >
                          View request
                        </button>
                      ) : (
                        <button
                          style={styles.requestButton}
                          onClick={() => sendChatRequest(member.id)}
                        >
                          Chat request
                        </button>
                      )}
                    </div>
                  );
                })}

                {filteredMembers.length === 0 && (
                  <p style={styles.muted}>
                    No members found.
                  </p>
                )}
              </div>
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
  layout: {
    display: "grid",
    gridTemplateColumns: "minmax(260px, 340px) 1fr",
    gap: "14px",
    padding: "14px",
    maxWidth: "1200px",
    margin: "auto",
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
  },
  callButtons: {
    display: "flex",
    gap: "8px",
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
    padding: "25px 18px",
    textAlign: "center",
  },
  chatIcon: {
    fontSize: "45px",
  },
  searchInput: {
    width: "100%",
    maxWidth: "420px",
    padding: "12px",
    border: "1px solid #dce3eb",
    borderRadius: "10px",
    margin: "15px 0",
  },
  memberResults: {
    maxWidth: "520px",
    margin: "auto",
    textAlign: "left",
  },
  searchResult: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "10px",
    padding: "12px 5px",
    borderBottom: "1px solid #edf0f4",
  },
  requestButton: {
    background: "#173b63",
    color: "#fff",
    border: 0,
    borderRadius: "8px",
    padding: "9px 12px",
    cursor: "pointer",
    fontSize: "12px",
  },
  openButton: {
    background: "#e5f3eb",
    color: "#16834b",
    border: 0,
    borderRadius: "8px",
    padding: "9px 12px",
    cursor: "pointer",
  },
};

export default Chat;