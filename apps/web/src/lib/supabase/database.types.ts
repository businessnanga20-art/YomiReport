export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      activity_log: {
        Row: {
          action: string
          created_at: string
          details: NonNullable<Json>
          entity: string | null
          entity_id: string | null
          id: string
          ip_hash: string | null
          organization_id: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          details?: NonNullable<Json>
          entity?: string | null
          entity_id?: string | null
          id?: string
          ip_hash?: string | null
          organization_id?: string | null
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          details?: NonNullable<Json>
          entity?: string | null
          entity_id?: string | null
          id?: string
          ip_hash?: string | null
          organization_id?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "activity_log_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_log_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      agents: {
        Row: {
          business_context: string | null
          checks: string[]
          created_at: string
          created_by: string | null
          depth: string
          description: string | null
          focus: string
          id: string
          instructions: string
          name: string
          organization_id: string
          starters: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_context?: string | null
          checks?: string[]
          created_at?: string
          created_by?: string | null
          depth?: string
          description?: string | null
          focus?: string
          id?: string
          instructions: string
          name: string
          organization_id: string
          starters?: string[]
          updated_at?: string
        }
        Update: {
          business_context?: string | null
          checks?: string[]
          created_at?: string
          created_by?: string | null
          depth?: string
          description?: string | null
          focus?: string
          id?: string
          instructions?: string
          name?: string
          organization_id?: string
          starters?: string[]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "agents_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agents_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_usage: {
        Row: {
          cost_usd: number
          created_at: string
          feature: string
          id: string
          model: string
          organization_id: string | null
          tokens_in: number
          tokens_out: number
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          cost_usd?: number
          created_at?: string
          feature: string
          id?: string
          model: string
          organization_id?: string | null
          tokens_in?: number
          tokens_out?: number
          user_id?: string | null
        }
        Update: {
          cost_usd?: number
          created_at?: string
          feature?: string
          id?: string
          model?: string
          organization_id?: string | null
          tokens_in?: number
          tokens_out?: number
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_usage_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_usage_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      alert_events: {
        Row: {
          alert_id: string
          created_at: string
          id: string
          message: string
          organization_id: string
          period_label: string | null
          project_id: string
          read_at: string | null
          updated_at: string
          value: number | null
        }
        ComputedFields: never
        Insert: {
          alert_id: string
          created_at?: string
          id?: string
          message: string
          organization_id: string
          period_label?: string | null
          project_id: string
          read_at?: string | null
          updated_at?: string
          value?: number | null
        }
        Update: {
          alert_id?: string
          created_at?: string
          id?: string
          message?: string
          organization_id?: string
          period_label?: string | null
          project_id?: string
          read_at?: string | null
          updated_at?: string
          value?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "alert_events_alert_id_organization_id_fkey"
            columns: ["alert_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "alerts"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "alert_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alert_events_project_id_organization_id_fkey"
            columns: ["project_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      alerts: {
        Row: {
          active: boolean
          condition: string
          created_at: string
          created_by: string | null
          date_column: string | null
          granularity: string | null
          id: string
          indicator_id: string
          last_checked_at: string | null
          last_message: string | null
          last_period: string | null
          last_value: number | null
          name: string
          organization_id: string
          project_id: string
          state: string
          threshold: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          condition: string
          created_at?: string
          created_by?: string | null
          date_column?: string | null
          granularity?: string | null
          id?: string
          indicator_id: string
          last_checked_at?: string | null
          last_message?: string | null
          last_period?: string | null
          last_value?: number | null
          name: string
          organization_id: string
          project_id: string
          state?: string
          threshold?: number | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          condition?: string
          created_at?: string
          created_by?: string | null
          date_column?: string | null
          granularity?: string | null
          id?: string
          indicator_id?: string
          last_checked_at?: string | null
          last_message?: string | null
          last_period?: string | null
          last_value?: number | null
          name?: string
          organization_id?: string
          project_id?: string
          state?: string
          threshold?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "alerts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alerts_indicator_id_organization_id_fkey"
            columns: ["indicator_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "indicators"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "alerts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alerts_project_id_organization_id_fkey"
            columns: ["project_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      announcements: {
        Row: {
          active: boolean
          created_at: string
          ends_at: string | null
          id: string
          level: string
          message: string
          starts_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          ends_at?: string | null
          id?: string
          level?: string
          message: string
          starts_at?: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          ends_at?: string | null
          id?: string
          level?: string
          message?: string
          starts_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      anomalies: {
        Row: {
          affected_pct: number | null
          affected_rows: number
          audit_id: string
          code: string
          column_names: string[]
          created_at: string
          details: NonNullable<Json>
          examples: NonNullable<Json>
          explanation: string | null
          family: string
          id: string
          organization_id: string
          row_indices: number[]
          safe: boolean
          severity: string
          status: string
          suggested_steps: NonNullable<Json>
          title: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          affected_pct?: number | null
          affected_rows?: number
          audit_id: string
          code: string
          column_names?: string[]
          created_at?: string
          details?: NonNullable<Json>
          examples?: NonNullable<Json>
          explanation?: string | null
          family: string
          id?: string
          organization_id: string
          row_indices?: number[]
          safe?: boolean
          severity: string
          status?: string
          suggested_steps?: NonNullable<Json>
          title?: string | null
          updated_at?: string
        }
        Update: {
          affected_pct?: number | null
          affected_rows?: number
          audit_id?: string
          code?: string
          column_names?: string[]
          created_at?: string
          details?: NonNullable<Json>
          examples?: NonNullable<Json>
          explanation?: string | null
          family?: string
          id?: string
          organization_id?: string
          row_indices?: number[]
          safe?: boolean
          severity?: string
          status?: string
          suggested_steps?: NonNullable<Json>
          title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "anomalies_audit_id_organization_id_fkey"
            columns: ["audit_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "audits"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "anomalies_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      audits: {
        Row: {
          created_at: string
          dataset_version_id: string
          dimension_scores: NonNullable<Json>
          finished_at: string | null
          id: string
          organization_id: string
          quality_score: number | null
          started_at: string | null
          status: string
          summary: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dataset_version_id: string
          dimension_scores?: NonNullable<Json>
          finished_at?: string | null
          id?: string
          organization_id: string
          quality_score?: number | null
          started_at?: string | null
          status?: string
          summary?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          created_at?: string
          dataset_version_id?: string
          dimension_scores?: NonNullable<Json>
          finished_at?: string | null
          id?: string
          organization_id?: string
          quality_score?: number | null
          started_at?: string | null
          status?: string
          summary?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "audits_dataset_version_id_organization_id_fkey"
            columns: ["dataset_version_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "dataset_versions"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "audits_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      automation_runs: {
        Row: {
          automation_id: string
          created_at: string
          finished_at: string | null
          id: string
          log: NonNullable<Json>
          organization_id: string
          project_id: string
          status: string
          trigger: string
        }
        ComputedFields: never
        Insert: {
          automation_id: string
          created_at?: string
          finished_at?: string | null
          id?: string
          log?: NonNullable<Json>
          organization_id: string
          project_id: string
          status?: string
          trigger?: string
        }
        Update: {
          automation_id?: string
          created_at?: string
          finished_at?: string | null
          id?: string
          log?: NonNullable<Json>
          organization_id?: string
          project_id?: string
          status?: string
          trigger?: string
        }
        Relationships: [
          {
            foreignKeyName: "automation_runs_automation_id_organization_id_fkey"
            columns: ["automation_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "automations"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "automation_runs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_runs_project_id_organization_id_fkey"
            columns: ["project_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      automations: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          frequency: string
          id: string
          kind: string
          last_run_at: string | null
          last_status: string | null
          name: string
          organization_id: string
          project_id: string
          run_day: number | null
          steps: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          frequency?: string
          id?: string
          kind?: string
          last_run_at?: string | null
          last_status?: string | null
          name: string
          organization_id: string
          project_id: string
          run_day?: number | null
          steps: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          frequency?: string
          id?: string
          kind?: string
          last_run_at?: string | null
          last_status?: string | null
          name?: string
          organization_id?: string
          project_id?: string
          run_day?: number | null
          steps?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "automations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automations_project_id_organization_id_fkey"
            columns: ["project_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      columns: {
        Row: {
          created_at: string
          dataset_version_id: string
          detected_type: string | null
          id: string
          is_sensitive: boolean
          name: string
          organization_id: string
          position: number
          profile: NonNullable<Json>
          role_confirmed: boolean
          semantic_role: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dataset_version_id: string
          detected_type?: string | null
          id?: string
          is_sensitive?: boolean
          name: string
          organization_id: string
          position: number
          profile?: NonNullable<Json>
          role_confirmed?: boolean
          semantic_role?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          dataset_version_id?: string
          detected_type?: string | null
          id?: string
          is_sensitive?: boolean
          name?: string
          organization_id?: string
          position?: number
          profile?: NonNullable<Json>
          role_confirmed?: boolean
          semantic_role?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "columns_dataset_version_id_organization_id_fkey"
            columns: ["dataset_version_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "dataset_versions"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "columns_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      comments: {
        Row: {
          author_id: string | null
          body: string
          created_at: string
          id: string
          mentions: string[]
          organization_id: string
          parent_id: string | null
          project_id: string
          resolved_at: string | null
          target_id: string
          target_type: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          body: string
          created_at?: string
          id?: string
          mentions?: string[]
          organization_id: string
          parent_id?: string | null
          project_id: string
          resolved_at?: string | null
          target_id: string
          target_type: string
        }
        Update: {
          author_id?: string | null
          body?: string
          created_at?: string
          id?: string
          mentions?: string[]
          organization_id?: string
          parent_id?: string | null
          project_id?: string
          resolved_at?: string | null
          target_id?: string
          target_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "comments_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comments_parent_id_organization_id_fkey"
            columns: ["parent_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "comments"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "comments_project_id_organization_id_fkey"
            columns: ["project_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      connections: {
        Row: {
          config: NonNullable<Json>
          created_at: string
          created_by: string | null
          id: string
          kind: string
          name: string
          organization_id: string
          secret_encrypted: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          config?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          name: string
          organization_id: string
          secret_encrypted: string
          updated_at?: string
        }
        Update: {
          config?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          name?: string
          organization_id?: string
          secret_encrypted?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "connections_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "connections_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      context_entries: {
        Row: {
          agent_id: string | null
          body: string
          created_at: string
          created_by: string | null
          id: string
          kind: string
          organization_id: string
          project_id: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          body: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          organization_id: string
          project_id?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          agent_id?: string | null
          body?: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          organization_id?: string
          project_id?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "context_entries_agent_fk"
            columns: ["agent_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "context_entries_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "context_entries_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "context_entries_project_id_organization_id_fkey"
            columns: ["project_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      custom_rules: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          definition: NonNullable<Json>
          id: string
          name: string
          organization_id: string
          project_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          definition: NonNullable<Json>
          id?: string
          name: string
          organization_id: string
          project_id: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          definition?: NonNullable<Json>
          id?: string
          name?: string
          organization_id?: string
          project_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "custom_rules_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custom_rules_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custom_rules_project_id_organization_id_fkey"
            columns: ["project_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      dashboard_versions: {
        Row: {
          created_at: string
          created_by: string | null
          dashboard_id: string
          id: string
          label: string
          organization_id: string
          snapshot: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          dashboard_id: string
          id?: string
          label: string
          organization_id: string
          snapshot: NonNullable<Json>
        }
        Update: {
          created_at?: string
          created_by?: string | null
          dashboard_id?: string
          id?: string
          label?: string
          organization_id?: string
          snapshot?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "dashboard_versions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dashboard_versions_dashboard_id_organization_id_fkey"
            columns: ["dashboard_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "dashboards"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "dashboard_versions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      dashboard_widgets: {
        Row: {
          config: NonNullable<Json>
          created_at: string
          dashboard_id: string
          id: string
          organization_id: string
          position: NonNullable<Json>
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          config?: NonNullable<Json>
          created_at?: string
          dashboard_id: string
          id?: string
          organization_id: string
          position?: NonNullable<Json>
          type: string
          updated_at?: string
        }
        Update: {
          config?: NonNullable<Json>
          created_at?: string
          dashboard_id?: string
          id?: string
          organization_id?: string
          position?: NonNullable<Json>
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "dashboard_widgets_dashboard_id_organization_id_fkey"
            columns: ["dashboard_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "dashboards"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "dashboard_widgets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      dashboards: {
        Row: {
          created_at: string
          created_by: string | null
          filters: NonNullable<Json>
          id: string
          layout: NonNullable<Json>
          name: string
          organization_id: string
          project_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          filters?: NonNullable<Json>
          id?: string
          layout?: NonNullable<Json>
          name: string
          organization_id: string
          project_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          filters?: NonNullable<Json>
          id?: string
          layout?: NonNullable<Json>
          name?: string
          organization_id?: string
          project_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "dashboards_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dashboards_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dashboards_project_id_organization_id_fkey"
            columns: ["project_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      dataset_versions: {
        Row: {
          column_count: number | null
          created_at: string
          created_by: string | null
          dataset_id: string
          id: string
          note: string | null
          organization_id: string
          parent_version_id: string | null
          quality_score: number | null
          row_count: number | null
          storage_path: string | null
          updated_at: string
          version_number: number
        }
        ComputedFields: never
        Insert: {
          column_count?: number | null
          created_at?: string
          created_by?: string | null
          dataset_id: string
          id?: string
          note?: string | null
          organization_id: string
          parent_version_id?: string | null
          quality_score?: number | null
          row_count?: number | null
          storage_path?: string | null
          updated_at?: string
          version_number: number
        }
        Update: {
          column_count?: number | null
          created_at?: string
          created_by?: string | null
          dataset_id?: string
          id?: string
          note?: string | null
          organization_id?: string
          parent_version_id?: string | null
          quality_score?: number | null
          row_count?: number | null
          storage_path?: string | null
          updated_at?: string
          version_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "dataset_versions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dataset_versions_dataset_id_organization_id_fkey"
            columns: ["dataset_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "datasets"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "dataset_versions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dataset_versions_parent_version_id_organization_id_fkey"
            columns: ["parent_version_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "dataset_versions"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      datasets: {
        Row: {
          column_count: number | null
          connection_id: string | null
          created_at: string
          created_by: string | null
          current_version_id: string | null
          domain: string | null
          id: string
          kobo_asset_uid: string | null
          kobo_connection_id: string | null
          kobo_recipe_id: string | null
          kobo_repeat_group: string | null
          kobo_synced_at: string | null
          name: string
          organization_id: string
          project_id: string
          quality_score: number | null
          row_count: number | null
          sheet_auto: boolean
          sheet_base_version_id: string | null
          sheet_error: string | null
          sheet_gid: string | null
          sheet_hash: string | null
          sheet_id: string | null
          sheet_name: string | null
          sheet_synced_at: string | null
          source: string
          source_config: Json | null
          source_file_name: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          column_count?: number | null
          connection_id?: string | null
          created_at?: string
          created_by?: string | null
          current_version_id?: string | null
          domain?: string | null
          id?: string
          kobo_asset_uid?: string | null
          kobo_connection_id?: string | null
          kobo_recipe_id?: string | null
          kobo_repeat_group?: string | null
          kobo_synced_at?: string | null
          name: string
          organization_id: string
          project_id: string
          quality_score?: number | null
          row_count?: number | null
          sheet_auto?: boolean
          sheet_base_version_id?: string | null
          sheet_error?: string | null
          sheet_gid?: string | null
          sheet_hash?: string | null
          sheet_id?: string | null
          sheet_name?: string | null
          sheet_synced_at?: string | null
          source?: string
          source_config?: Json | null
          source_file_name?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          column_count?: number | null
          connection_id?: string | null
          created_at?: string
          created_by?: string | null
          current_version_id?: string | null
          domain?: string | null
          id?: string
          kobo_asset_uid?: string | null
          kobo_connection_id?: string | null
          kobo_recipe_id?: string | null
          kobo_repeat_group?: string | null
          kobo_synced_at?: string | null
          name?: string
          organization_id?: string
          project_id?: string
          quality_score?: number | null
          row_count?: number | null
          sheet_auto?: boolean
          sheet_base_version_id?: string | null
          sheet_error?: string | null
          sheet_gid?: string | null
          sheet_hash?: string | null
          sheet_id?: string | null
          sheet_name?: string | null
          sheet_synced_at?: string | null
          source?: string
          source_config?: Json | null
          source_file_name?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "datasets_connection_fk"
            columns: ["connection_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "connections"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "datasets_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "datasets_current_version_fkey"
            columns: ["current_version_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "dataset_versions"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "datasets_kobo_connection_fk"
            columns: ["kobo_connection_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "kobo_connections"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "datasets_kobo_recipe_fk"
            columns: ["kobo_recipe_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "recipes"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "datasets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "datasets_project_id_organization_id_fkey"
            columns: ["project_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "datasets_sheet_base_version_fk"
            columns: ["sheet_base_version_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "dataset_versions"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      indicators: {
        Row: {
          created_at: string
          created_by: string | null
          definition: NonNullable<Json>
          domain: string | null
          format: string
          id: string
          is_auto: boolean
          name: string
          organization_id: string
          project_id: string
          target: number | null
          thresholds: NonNullable<Json>
          unit: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          definition: NonNullable<Json>
          domain?: string | null
          format?: string
          id?: string
          is_auto?: boolean
          name: string
          organization_id: string
          project_id: string
          target?: number | null
          thresholds?: NonNullable<Json>
          unit?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          definition?: NonNullable<Json>
          domain?: string | null
          format?: string
          id?: string
          is_auto?: boolean
          name?: string
          organization_id?: string
          project_id?: string
          target?: number | null
          thresholds?: NonNullable<Json>
          unit?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "indicators_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "indicators_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "indicators_project_id_organization_id_fkey"
            columns: ["project_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      invitations: {
        Row: {
          accepted_at: string | null
          created_at: string
          email: string
          expires_at: string
          id: string
          invited_by: string | null
          organization_id: string
          role: string
          token: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          created_at?: string
          email: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          organization_id: string
          role: string
          token?: string
          updated_at?: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          organization_id?: string
          role?: string
          token?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "invitations_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invitations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      jobs: {
        Row: {
          attempts: number
          created_at: string
          created_by: string | null
          error: string | null
          finished_at: string | null
          id: string
          organization_id: string
          payload: NonNullable<Json>
          progress: number
          started_at: string | null
          status: string
          step_label: string | null
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          created_by?: string | null
          error?: string | null
          finished_at?: string | null
          id?: string
          organization_id: string
          payload?: NonNullable<Json>
          progress?: number
          started_at?: string | null
          status?: string
          step_label?: string | null
          type: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          created_by?: string | null
          error?: string | null
          finished_at?: string | null
          id?: string
          organization_id?: string
          payload?: NonNullable<Json>
          progress?: number
          started_at?: string | null
          status?: string
          step_label?: string | null
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "jobs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      kobo_connections: {
        Row: {
          api_token_encrypted: string
          created_at: string
          created_by: string | null
          id: string
          last_used_at: string | null
          organization_id: string
          server_url: string
          updated_at: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          api_token_encrypted: string
          created_at?: string
          created_by?: string | null
          id?: string
          last_used_at?: string | null
          organization_id: string
          server_url: string
          updated_at?: string
          username?: string | null
        }
        Update: {
          api_token_encrypted?: string
          created_at?: string
          created_by?: string | null
          id?: string
          last_used_at?: string | null
          organization_id?: string
          server_url?: string
          updated_at?: string
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "kobo_connections_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kobo_connections_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      memberships: {
        Row: {
          created_at: string
          id: string
          invited_by: string | null
          organization_id: string
          role: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          invited_by?: string | null
          organization_id: string
          role: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          invited_by?: string | null
          organization_id?: string
          role?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memberships_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memberships_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memberships_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      missions: {
        Row: {
          agent_id: string | null
          answer_text: string | null
          cost_usd: number
          created_at: string
          id: string
          organization_id: string
          plan: Json | null
          project_id: string
          question: string
          result_summary: Json | null
          status: string
          tokens_in: number
          tokens_out: number
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          answer_text?: string | null
          cost_usd?: number
          created_at?: string
          id?: string
          organization_id: string
          plan?: Json | null
          project_id: string
          question: string
          result_summary?: Json | null
          status?: string
          tokens_in?: number
          tokens_out?: number
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          agent_id?: string | null
          answer_text?: string | null
          cost_usd?: number
          created_at?: string
          id?: string
          organization_id?: string
          plan?: Json | null
          project_id?: string
          question?: string
          result_summary?: Json | null
          status?: string
          tokens_in?: number
          tokens_out?: number
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "missions_agent_fk"
            columns: ["agent_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "missions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "missions_project_id_organization_id_fkey"
            columns: ["project_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "missions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          href: string | null
          id: string
          kind: string
          organization_id: string
          project_id: string | null
          read_at: string | null
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          href?: string | null
          id?: string
          kind: string
          organization_id: string
          project_id?: string | null
          read_at?: string | null
          title: string
          user_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          href?: string | null
          id?: string
          kind?: string
          organization_id?: string
          project_id?: string | null
          read_at?: string | null
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_project_id_organization_id_fkey"
            columns: ["project_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "notifications_user_id_organization_id_fkey"
            columns: ["user_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["user_id", "organization_id"]
          },
        ]
      }
      organizations: {
        Row: {
          brand_color: string | null
          brand_footer: string | null
          brand_palette: string[]
          country: string
          created_at: string
          data_retention_days: number
          default_currency: string
          id: string
          logo_url: string | null
          name: string
          slug: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          brand_color?: string | null
          brand_footer?: string | null
          brand_palette?: string[]
          country?: string
          created_at?: string
          data_retention_days?: number
          default_currency?: string
          id?: string
          logo_url?: string | null
          name: string
          slug: string
          status?: string
          updated_at?: string
        }
        Update: {
          brand_color?: string | null
          brand_footer?: string | null
          brand_palette?: string[]
          country?: string
          created_at?: string
          data_retention_days?: number
          default_currency?: string
          id?: string
          logo_url?: string | null
          name?: string
          slug?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      payment_events: {
        Row: {
          event_id: string
          id: string
          organization_id: string | null
          payload: NonNullable<Json>
          payment_id: string | null
          processed_at: string | null
          provider: string
          received_at: string
        }
        ComputedFields: never
        Insert: {
          event_id: string
          id?: string
          organization_id?: string | null
          payload?: NonNullable<Json>
          payment_id?: string | null
          processed_at?: string | null
          provider: string
          received_at?: string
        }
        Update: {
          event_id?: string
          id?: string
          organization_id?: string | null
          payload?: NonNullable<Json>
          payment_id?: string | null
          processed_at?: string | null
          provider?: string
          received_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_events_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          covered_from: string | null
          covered_until: string | null
          created_at: string
          created_by: string | null
          currency: string
          id: string
          invoice_number: string | null
          invoice_path: string | null
          organization_id: string
          period_months: number
          phone: string | null
          plan_code: string
          provider: string
          provider_reference: string | null
          rejection_reason: string | null
          status: string
          updated_at: string
          validated_at: string | null
          validated_by: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          covered_from?: string | null
          covered_until?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          id?: string
          invoice_number?: string | null
          invoice_path?: string | null
          organization_id: string
          period_months: number
          phone?: string | null
          plan_code: string
          provider?: string
          provider_reference?: string | null
          rejection_reason?: string | null
          status?: string
          updated_at?: string
          validated_at?: string | null
          validated_by?: string | null
        }
        Update: {
          amount?: number
          covered_from?: string | null
          covered_until?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          id?: string
          invoice_number?: string | null
          invoice_path?: string | null
          organization_id?: string
          period_months?: number
          phone?: string | null
          plan_code?: string
          provider?: string
          provider_reference?: string | null
          rejection_reason?: string | null
          status?: string
          updated_at?: string
          validated_at?: string | null
          validated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_plan_code_fkey"
            columns: ["plan_code"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "payments_validated_by_fkey"
            columns: ["validated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      plans: {
        Row: {
          active: boolean
          code: string
          created_at: string
          currency: string
          id: string
          limits: NonNullable<Json>
          name: string
          price_monthly: number | null
          price_quarterly: number | null
          price_yearly: number | null
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          currency?: string
          id?: string
          limits?: NonNullable<Json>
          name: string
          price_monthly?: number | null
          price_quarterly?: number | null
          price_yearly?: number | null
          sort_order?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          currency?: string
          id?: string
          limits?: NonNullable<Json>
          name?: string
          price_monthly?: number | null
          price_quarterly?: number | null
          price_yearly?: number | null
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      platform_settings: {
        Row: {
          ai_cost_alert_usd: number
          created_at: string
          exchange_rates: NonNullable<Json>
          id: boolean
          invoice_issuer_details: string | null
          invoice_issuer_name: string
          maintenance_message: string | null
          maintenance_mode: boolean
          orange_money_holder: string | null
          orange_money_number: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ai_cost_alert_usd?: number
          created_at?: string
          exchange_rates?: NonNullable<Json>
          id?: boolean
          invoice_issuer_details?: string | null
          invoice_issuer_name?: string
          maintenance_message?: string | null
          maintenance_mode?: boolean
          orange_money_holder?: string | null
          orange_money_number?: string | null
          updated_at?: string
        }
        Update: {
          ai_cost_alert_usd?: number
          created_at?: string
          exchange_rates?: NonNullable<Json>
          id?: boolean
          invoice_issuer_details?: string | null
          invoice_issuer_name?: string
          maintenance_message?: string | null
          maintenance_mode?: boolean
          orange_money_holder?: string | null
          orange_money_number?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          full_name: string | null
          id: string
          is_super_admin: boolean
          last_seen_at: string | null
          phone: string | null
          sign_in_count: number
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          full_name?: string | null
          id: string
          is_super_admin?: boolean
          last_seen_at?: string | null
          phone?: string | null
          sign_in_count?: number
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          full_name?: string | null
          id?: string
          is_super_admin?: boolean
          last_seen_at?: string | null
          phone?: string | null
          sign_in_count?: number
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      project_members: {
        Row: {
          created_at: string
          organization_id: string
          project_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          organization_id: string
          project_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          organization_id?: string
          project_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_members_project_id_organization_id_fkey"
            columns: ["project_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "project_members_user_id_organization_id_fkey"
            columns: ["user_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["user_id", "organization_id"]
          },
        ]
      }
      project_presence: {
        Row: {
          organization_id: string
          project_id: string
          seen_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          organization_id: string
          project_id: string
          seen_at?: string
          user_id?: string
        }
        Update: {
          organization_id?: string
          project_id?: string
          seen_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_presence_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_presence_project_id_organization_id_fkey"
            columns: ["project_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "project_presence_user_id_organization_id_fkey"
            columns: ["user_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["user_id", "organization_id"]
          },
        ]
      }
      projects: {
        Row: {
          archived: boolean
          created_at: string
          created_by: string | null
          description: string | null
          domain: string
          id: string
          name: string
          organization_id: string
          updated_at: string
          visibility: string
        }
        ComputedFields: never
        Insert: {
          archived?: boolean
          created_at?: string
          created_by?: string | null
          description?: string | null
          domain?: string
          id?: string
          name: string
          organization_id: string
          updated_at?: string
          visibility?: string
        }
        Update: {
          archived?: boolean
          created_at?: string
          created_by?: string | null
          description?: string | null
          domain?: string
          id?: string
          name?: string
          organization_id?: string
          updated_at?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "projects_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      recipes: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          name: string
          organization_id: string
          project_id: string
          steps: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          organization_id: string
          project_id: string
          steps?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          organization_id?: string
          project_id?: string
          steps?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "recipes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipes_project_id_organization_id_fkey"
            columns: ["project_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      reports: {
        Row: {
          config: NonNullable<Json>
          created_at: string
          created_by: string | null
          generated_at: string | null
          id: string
          last_file_path: string | null
          name: string
          organization_id: string
          project_id: string
          template: boolean
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          config?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          generated_at?: string | null
          id?: string
          last_file_path?: string | null
          name: string
          organization_id: string
          project_id: string
          template?: boolean
          type: string
          updated_at?: string
        }
        Update: {
          config?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          generated_at?: string | null
          id?: string
          last_file_path?: string | null
          name?: string
          organization_id?: string
          project_id?: string
          template?: boolean
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reports_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_project_id_organization_id_fkey"
            columns: ["project_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      share_links: {
        Row: {
          created_at: string
          created_by: string | null
          embed: boolean
          embed_sites: string[]
          embed_theme: string
          expires_at: string | null
          id: string
          organization_id: string
          password_hash: string | null
          revoked: boolean
          target_id: string
          target_type: string
          token: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          embed?: boolean
          embed_sites?: string[]
          embed_theme?: string
          expires_at?: string | null
          id?: string
          organization_id: string
          password_hash?: string | null
          revoked?: boolean
          target_id: string
          target_type: string
          token?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          embed?: boolean
          embed_sites?: string[]
          embed_theme?: string
          expires_at?: string | null
          id?: string
          organization_id?: string
          password_hash?: string | null
          revoked?: boolean
          target_id?: string
          target_type?: string
          token?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "share_links_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "share_links_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      stories: {
        Row: {
          chapters: NonNullable<Json>
          created_at: string
          created_by: string | null
          id: string
          intro: string | null
          organization_id: string
          project_id: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          chapters?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          id?: string
          intro?: string | null
          organization_id: string
          project_id: string
          title: string
          updated_at?: string
        }
        Update: {
          chapters?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          id?: string
          intro?: string | null
          organization_id?: string
          project_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "stories_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stories_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stories_project_id_organization_id_fkey"
            columns: ["project_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      subscription_reminders: {
        Row: {
          created_at: string
          id: string
          kind: string
          organization_id: string
          period_end: string
          sent_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          organization_id: string
          period_end: string
          sent_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          organization_id?: string
          period_end?: string
          sent_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscription_reminders_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          created_at: string
          current_period_end: string
          current_period_start: string
          id: string
          organization_id: string
          plan_code: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          current_period_end: string
          current_period_start?: string
          id?: string
          organization_id: string
          plan_code: string
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          current_period_end?: string
          current_period_start?: string
          id?: string
          organization_id?: string
          plan_code?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_plan_code_fkey"
            columns: ["plan_code"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["code"]
          },
        ]
      }
      transform_steps: {
        Row: {
          applied_at: string
          applied_by: string | null
          created_at: string
          dataset_id: string
          from_version_id: string | null
          id: string
          operation: string
          organization_id: string
          params: NonNullable<Json>
          rows_affected: number | null
          to_version_id: string | null
          undone: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          applied_at?: string
          applied_by?: string | null
          created_at?: string
          dataset_id: string
          from_version_id?: string | null
          id?: string
          operation: string
          organization_id: string
          params?: NonNullable<Json>
          rows_affected?: number | null
          to_version_id?: string | null
          undone?: boolean
          updated_at?: string
        }
        Update: {
          applied_at?: string
          applied_by?: string | null
          created_at?: string
          dataset_id?: string
          from_version_id?: string | null
          id?: string
          operation?: string
          organization_id?: string
          params?: NonNullable<Json>
          rows_affected?: number | null
          to_version_id?: string | null
          undone?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "transform_steps_applied_by_fkey"
            columns: ["applied_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transform_steps_dataset_id_organization_id_fkey"
            columns: ["dataset_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "datasets"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "transform_steps_from_version_id_organization_id_fkey"
            columns: ["from_version_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "dataset_versions"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "transform_steps_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transform_steps_to_version_id_organization_id_fkey"
            columns: ["to_version_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "dataset_versions"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      usage_counters: {
        Row: {
          ai_questions: number
          created_at: string
          files_imported: number
          id: string
          organization_id: string
          period: string
          reports_generated: number
          rows_processed: number
          storage_bytes: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ai_questions?: number
          created_at?: string
          files_imported?: number
          id?: string
          organization_id: string
          period: string
          reports_generated?: number
          rows_processed?: number
          storage_bytes?: number
          updated_at?: string
        }
        Update: {
          ai_questions?: number
          created_at?: string
          files_imported?: number
          id?: string
          organization_id?: string
          period?: string
          reports_generated?: number
          rows_processed?: number
          storage_bytes?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "usage_counters_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_invitation: { Args: { invite_token: string }; Returns: string }
      admin_ai_usage: {
        Args: { from_ts: string; to_ts: string }
        Returns: {
          calls: number
          cost_usd: number
          feature: string
          month: string
          organization_id: string
          tokens_in: number
          tokens_out: number
        }[]
      }
      admin_storage_usage: {
        Args: Record<PropertyKey, never>
        Returns: {
          bytes: number
          files: number
          organization_id: string
        }[]
      }
      admin_usage: {
        Args: { from_ts: string; to_ts: string }
        Returns: {
          ai_questions: number
          audits: number
          corrections: number
          exports: number
          imports: number
          organization_id: string
          reports: number
          user_id: string
        }[]
      }
      admin_users: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          email: string
          email_confirmed_at: string
          full_name: string
          id: string
          is_super_admin: boolean
          last_seen_at: string
          last_sign_in_at: string
          sign_in_count: number
          status: string
        }[]
      }
      claim_next_job: {
        Args: { job_types?: string[] }
        Returns: {
          attempts: number
          created_at: string
          created_by: string | null
          error: string | null
          finished_at: string | null
          id: string
          organization_id: string
          payload: NonNullable<Json>
          progress: number
          started_at: string | null
          status: string
          step_label: string | null
          type: string
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "jobs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      confirm_payment: {
        Args: { payment_id: string }
        Returns: {
          amount: number
          covered_from: string | null
          covered_until: string | null
          created_at: string
          created_by: string | null
          currency: string
          id: string
          invoice_number: string | null
          invoice_path: string | null
          organization_id: string
          period_months: number
          phone: string | null
          plan_code: string
          provider: string
          provider_reference: string | null
          rejection_reason: string | null
          status: string
          updated_at: string
          validated_at: string | null
          validated_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "payments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_organization: {
        Args: { org_country?: string; org_currency?: string; org_name: string }
        Returns: string
      }
      expire_subscriptions: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      get_invitation: {
        Args: { invite_token: string }
        Returns: {
          accepted: boolean
          email: string
          expired: boolean
          organization_name: string
          role: string
        }[]
      }
      log_activity: {
        Args: {
          action_name: string
          entity_name?: string
          extra?: Json
          org_id: string
          target_id?: string
        }
        Returns: string
      }
      org_id_from_path: { Args: { path: string }; Returns: string }
      organization_members: {
        Args: { org_id: string }
        Returns: {
          email: string
          full_name: string
          joined_at: string
          last_seen_at: string
          role: string
          status: string
          user_id: string
        }[]
      }
      organization_storage_objects: {
        Args: { org_id: string }
        Returns: {
          bucket_id: string
          object_name: string
        }[]
      }
      project_history: {
        Args: {
          max_rows?: number
          person?: string
          project: string
          since?: string
        }
        Returns: {
          action: string
          created_at: string
          entity: string
          full_name: string
          label: string
          user_id: string
        }[]
      }
      random_token: { Args: Record<PropertyKey, never>; Returns: string }
      record_sign_in: { Args: Record<PropertyKey, never>; Returns: undefined }
      reject_payment: {
        Args: { payment_id: string; reason?: string }
        Returns: {
          amount: number
          covered_from: string | null
          covered_until: string | null
          created_at: string
          created_by: string | null
          currency: string
          id: string
          invoice_number: string | null
          invoice_path: string | null
          organization_id: string
          period_months: number
          phone: string | null
          plan_code: string
          provider: string
          provider_reference: string | null
          rejection_reason: string | null
          status: string
          updated_at: string
          validated_at: string | null
          validated_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "payments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      requeue_stale_jobs: { Args: { max_minutes?: number }; Returns: number }
      retention_expired_raw_files: {
        Args: { max_files?: number }
        Returns: {
          dataset_id: string
          object_name: string
          organization_id: string
          size_bytes: number
          uploaded_at: string
        }[]
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
