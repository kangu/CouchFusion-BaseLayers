/**
 * Users Hub - Manages SSE connections mapped by username
 * Provides a centralized way to broadcast user document changes to connected clients
 */

type Send = (data: string) => void

class UsersHub {
  private map = new Map<string, Set<Send>>()

  registerSSE(username: string, send: Send): () => void {
    const connections = this.map.get(username) ?? new Set<Send>()
    connections.add(send)
    this.map.set(username, connections)
    return () => {
      if (connections.delete(send) && !connections.size) this.map.delete(username)
    }
  }

  broadcastToUser(username: string, payload: unknown): void {
    const connections = this.map.get(username)
    if (!connections) return
    const data = JSON.stringify(payload)
    for (const send of connections) send(data)
  }

  /**
   * Get list of currently online usernames
   */
  onlineUsernames(): string[] {
    return Array.from(this.map.keys())
  }

  /**
   * Get statistics about connected users
   */
  getStats(): { totalUsers: number, totalConnections: number } {
    let totalConnections = 0
    for (const connections of this.map.values()) {
      totalConnections += connections.size
    }
    
    return {
      totalUsers: this.map.size,
      totalConnections
    }
  }
}

export const usersHub = new UsersHub()
