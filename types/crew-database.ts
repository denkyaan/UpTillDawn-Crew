export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      admin_artist_agreement_signature_requests: {
        Row: {
          agreement_version_id: string
          cancelled_at: string | null
          created_at: string
          created_by: string
          id: string
          recipient_email: string
          status: string
        }
        Insert: {
          agreement_version_id: string
          cancelled_at?: string | null
          created_at?: string
          created_by?: string
          id?: string
          recipient_email: string
          status?: string
        }
        Update: {
          agreement_version_id?: string
          cancelled_at?: string | null
          created_at?: string
          created_by?: string
          id?: string
          recipient_email?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_artist_agreement_signature_requ_agreement_version_id_fkey"
            columns: ["agreement_version_id"]
            isOneToOne: false
            referencedRelation: "admin_artist_agreement_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_artist_agreement_versions: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          booking_id: string
          created_at: string
          created_by: string
          id: string
          snapshot: Json
          version_number: number
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          booking_id: string
          created_at?: string
          created_by?: string
          id?: string
          snapshot: Json
          version_number: number
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          booking_id?: string
          created_at?: string
          created_by?: string
          id?: string
          snapshot?: Json
          version_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "admin_artist_agreement_versions_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "admin_artist_bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_artist_booking_communications: {
        Row: {
          actor_id: string
          booking_id: string
          created_at: string
          details: string
          id: string
          kind: string
        }
        Insert: {
          actor_id?: string
          booking_id: string
          created_at?: string
          details: string
          id?: string
          kind: string
        }
        Update: {
          actor_id?: string
          booking_id?: string
          created_at?: string
          details?: string
          id?: string
          kind?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_artist_booking_communications_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "admin_artist_bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_artist_booking_note_audit: {
        Row: {
          actor_id: string | null
          booking_id: string
          changed_at: string
          id: string
          new_length: number
          previous_length: number
        }
        Insert: {
          actor_id?: string | null
          booking_id: string
          changed_at?: string
          id?: string
          new_length: number
          previous_length: number
        }
        Update: {
          actor_id?: string | null
          booking_id?: string
          changed_at?: string
          id?: string
          new_length?: number
          previous_length?: number
        }
        Relationships: [
          {
            foreignKeyName: "admin_artist_booking_note_audit_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "admin_artist_bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_artist_bookings: {
        Row: {
          agency_contact_id: string | null
          agreement_cancellation_terms: string | null
          agreement_governing_law: string | null
          agreement_liability_terms: string | null
          agreement_payment_terms: string | null
          artist_name: string
          created_at: string
          created_by: string
          currency: string
          event_id: string
          fee_amount: number | null
          follow_up_at: string | null
          id: string
          internal_notes: string | null
          performance_at: string | null
          rider_notes: string | null
          status: string
          updated_at: string
        }
        Insert: {
          agency_contact_id?: string | null
          agreement_cancellation_terms?: string | null
          agreement_governing_law?: string | null
          agreement_liability_terms?: string | null
          agreement_payment_terms?: string | null
          artist_name: string
          created_at?: string
          created_by?: string
          currency?: string
          event_id: string
          fee_amount?: number | null
          follow_up_at?: string | null
          id?: string
          internal_notes?: string | null
          performance_at?: string | null
          rider_notes?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          agency_contact_id?: string | null
          agreement_cancellation_terms?: string | null
          agreement_governing_law?: string | null
          agreement_liability_terms?: string | null
          agreement_payment_terms?: string | null
          artist_name?: string
          created_at?: string
          created_by?: string
          currency?: string
          event_id?: string
          fee_amount?: number | null
          follow_up_at?: string | null
          id?: string
          internal_notes?: string | null
          performance_at?: string | null
          rider_notes?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_artist_bookings_agency_contact_id_fkey"
            columns: ["agency_contact_id"]
            isOneToOne: false
            referencedRelation: "admin_counterparties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_artist_bookings_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_automation_runs: {
        Row: {
          completed_at: string
          delivered: number
          error_code: string | null
          id: string
        }
        Insert: {
          completed_at?: string
          delivered?: number
          error_code?: string | null
          id?: string
        }
        Update: {
          completed_at?: string
          delivered?: number
          error_code?: string | null
          id?: string
        }
        Relationships: []
      }
      admin_bank_statement_transactions: {
        Row: {
          amount_cents: number
          booked_on: string
          currency: string
          description: string
          direction: string
          id: string
          ignored_at: string | null
          ignored_by: string | null
          ignored_reason: string | null
          imported_at: string
          imported_by: string
          linked_document_id: string | null
          payment_reference: string
          posted_at: string | null
          posted_by: string | null
          posted_payment_id: string | null
          transaction_id: string
        }
        Insert: {
          amount_cents: number
          booked_on: string
          currency?: string
          description?: string
          direction: string
          id?: string
          ignored_at?: string | null
          ignored_by?: string | null
          ignored_reason?: string | null
          imported_at?: string
          imported_by: string
          linked_document_id?: string | null
          payment_reference?: string
          posted_at?: string | null
          posted_by?: string | null
          posted_payment_id?: string | null
          transaction_id: string
        }
        Update: {
          amount_cents?: number
          booked_on?: string
          currency?: string
          description?: string
          direction?: string
          id?: string
          ignored_at?: string | null
          ignored_by?: string | null
          ignored_reason?: string | null
          imported_at?: string
          imported_by?: string
          linked_document_id?: string | null
          payment_reference?: string
          posted_at?: string | null
          posted_by?: string | null
          posted_payment_id?: string | null
          transaction_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_bank_statement_transactions_linked_document_id_fkey"
            columns: ["linked_document_id"]
            isOneToOne: false
            referencedRelation: "admin_financial_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_bank_statement_transactions_linked_document_id_fkey"
            columns: ["linked_document_id"]
            isOneToOne: false
            referencedRelation: "admin_financial_payment_balances"
            referencedColumns: ["document_id"]
          },
          {
            foreignKeyName: "admin_bank_statement_transactions_posted_payment_id_fkey"
            columns: ["posted_payment_id"]
            isOneToOne: true
            referencedRelation: "admin_financial_payments"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_billing_profile: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          city: string
          country_code: string
          enterprise_number: string
          iban: string
          name: string
          peppol_endpoint: string
          postal_code: string
          singleton: boolean
          street_address: string
          tax_registration: string
          updated_at: string
          updated_by: string | null
          vat_number: string
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          city?: string
          country_code?: string
          enterprise_number?: string
          iban?: string
          name?: string
          peppol_endpoint?: string
          postal_code?: string
          singleton?: boolean
          street_address?: string
          tax_registration?: string
          updated_at?: string
          updated_by?: string | null
          vat_number?: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          city?: string
          country_code?: string
          enterprise_number?: string
          iban?: string
          name?: string
          peppol_endpoint?: string
          postal_code?: string
          singleton?: boolean
          street_address?: string
          tax_registration?: string
          updated_at?: string
          updated_by?: string | null
          vat_number?: string
        }
        Relationships: []
      }
      admin_billing_profile_audit: {
        Row: {
          actor_id: string | null
          created_at: string
          id: number
          new_record: Json | null
          old_record: Json | null
        }
        Insert: {
          actor_id?: string | null
          created_at?: string
          id?: never
          new_record?: Json | null
          old_record?: Json | null
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          id?: never
          new_record?: Json | null
          old_record?: Json | null
        }
        Relationships: []
      }
      admin_counterparties: {
        Row: {
          address: Json
          bic: string | null
          city: string | null
          country_code: string | null
          created_at: string
          email: string | null
          enterprise_number: string | null
          iban: string | null
          id: string
          kind: string
          name: string
          payment_terms_days: number | null
          peppol_endpoint: string | null
          postal_code: string | null
          street_address: string | null
          updated_at: string
          vat_number: string | null
        }
        Insert: {
          address?: Json
          bic?: string | null
          city?: string | null
          country_code?: string | null
          created_at?: string
          email?: string | null
          enterprise_number?: string | null
          iban?: string | null
          id?: string
          kind: string
          name: string
          payment_terms_days?: number | null
          peppol_endpoint?: string | null
          postal_code?: string | null
          street_address?: string | null
          updated_at?: string
          vat_number?: string | null
        }
        Update: {
          address?: Json
          bic?: string | null
          city?: string | null
          country_code?: string | null
          created_at?: string
          email?: string | null
          enterprise_number?: string | null
          iban?: string | null
          id?: string
          kind?: string
          name?: string
          payment_terms_days?: number | null
          peppol_endpoint?: string | null
          postal_code?: string | null
          street_address?: string | null
          updated_at?: string
          vat_number?: string | null
        }
        Relationships: []
      }
      admin_financial_attachments: {
        Row: {
          created_at: string
          document_id: string
          id: string
          mime_type: string
          original_name: string
          sha256: string | null
          size_bytes: number
          storage_path: string
          uploaded_by: string
        }
        Insert: {
          created_at?: string
          document_id: string
          id?: string
          mime_type: string
          original_name: string
          sha256?: string | null
          size_bytes: number
          storage_path: string
          uploaded_by?: string
        }
        Update: {
          created_at?: string
          document_id?: string
          id?: string
          mime_type?: string
          original_name?: string
          sha256?: string | null
          size_bytes?: number
          storage_path?: string
          uploaded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_financial_attachments_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "admin_financial_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_financial_attachments_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "admin_financial_payment_balances"
            referencedColumns: ["document_id"]
          },
        ]
      }
      admin_financial_audit: {
        Row: {
          actor_id: string | null
          created_at: string
          document_id: string
          id: number
          new_record: Json | null
          old_record: Json | null
          operation: string
        }
        Insert: {
          actor_id?: string | null
          created_at?: string
          document_id: string
          id?: never
          new_record?: Json | null
          old_record?: Json | null
          operation: string
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          document_id?: string
          id?: never
          new_record?: Json | null
          old_record?: Json | null
          operation?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_financial_audit_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "admin_financial_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_financial_audit_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "admin_financial_payment_balances"
            referencedColumns: ["document_id"]
          },
        ]
      }
      admin_financial_documents: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          buyer_reference: string | null
          counterparty_id: string | null
          created_at: string
          created_by: string
          currency: string
          delivery_country: string | null
          delivery_date: string | null
          document_number: string | null
          due_date: string | null
          event_id: string | null
          external_reference: string | null
          gross_amount: number | null
          id: string
          issue_date: string | null
          kind: string
          net_amount: number
          notes: string | null
          order_reference: string | null
          original_invoice_id: string | null
          peppol_message_id: string | null
          peppol_status: string
          status: string
          tax_amount: number
          updated_at: string
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          buyer_reference?: string | null
          counterparty_id?: string | null
          created_at?: string
          created_by?: string
          currency?: string
          delivery_country?: string | null
          delivery_date?: string | null
          document_number?: string | null
          due_date?: string | null
          event_id?: string | null
          external_reference?: string | null
          gross_amount?: number | null
          id?: string
          issue_date?: string | null
          kind: string
          net_amount?: number
          notes?: string | null
          order_reference?: string | null
          original_invoice_id?: string | null
          peppol_message_id?: string | null
          peppol_status?: string
          status?: string
          tax_amount?: number
          updated_at?: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          buyer_reference?: string | null
          counterparty_id?: string | null
          created_at?: string
          created_by?: string
          currency?: string
          delivery_country?: string | null
          delivery_date?: string | null
          document_number?: string | null
          due_date?: string | null
          event_id?: string | null
          external_reference?: string | null
          gross_amount?: number | null
          id?: string
          issue_date?: string | null
          kind?: string
          net_amount?: number
          notes?: string | null
          order_reference?: string | null
          original_invoice_id?: string | null
          peppol_message_id?: string | null
          peppol_status?: string
          status?: string
          tax_amount?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_financial_documents_counterparty_id_fkey"
            columns: ["counterparty_id"]
            isOneToOne: false
            referencedRelation: "admin_counterparties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_financial_documents_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_financial_documents_original_invoice_id_fkey"
            columns: ["original_invoice_id"]
            isOneToOne: false
            referencedRelation: "admin_financial_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_financial_documents_original_invoice_id_fkey"
            columns: ["original_invoice_id"]
            isOneToOne: false
            referencedRelation: "admin_financial_payment_balances"
            referencedColumns: ["document_id"]
          },
        ]
      }
      admin_financial_line_imports: {
        Row: {
          created_at: string
          created_by: string
          document_id: string
          id: string
          row_count: number
          source_name: string
          source_sha256: string
        }
        Insert: {
          created_at?: string
          created_by: string
          document_id: string
          id: string
          row_count: number
          source_name: string
          source_sha256: string
        }
        Update: {
          created_at?: string
          created_by?: string
          document_id?: string
          id?: string
          row_count?: number
          source_name?: string
          source_sha256?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_financial_line_imports_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "admin_financial_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_financial_line_imports_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "admin_financial_payment_balances"
            referencedColumns: ["document_id"]
          },
        ]
      }
      admin_financial_lines: {
        Row: {
          created_at: string
          description: string
          document_id: string
          id: string
          quantity: number
          unit_code: string
          unit_price: number
          vat_category: string | null
          vat_exemption_reason: string | null
          vat_rate: number
        }
        Insert: {
          created_at?: string
          description: string
          document_id: string
          id?: string
          quantity?: number
          unit_code?: string
          unit_price?: number
          vat_category?: string | null
          vat_exemption_reason?: string | null
          vat_rate?: number
        }
        Update: {
          created_at?: string
          description?: string
          document_id?: string
          id?: string
          quantity?: number
          unit_code?: string
          unit_price?: number
          vat_category?: string | null
          vat_exemption_reason?: string | null
          vat_rate?: number
        }
        Relationships: [
          {
            foreignKeyName: "admin_financial_lines_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "admin_financial_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_financial_lines_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "admin_financial_payment_balances"
            referencedColumns: ["document_id"]
          },
        ]
      }
      admin_financial_payments: {
        Row: {
          amount: number
          bank_reference: string | null
          created_at: string
          created_by: string
          document_id: string
          id: string
          note: string | null
          paid_on: string
        }
        Insert: {
          amount: number
          bank_reference?: string | null
          created_at?: string
          created_by?: string
          document_id: string
          id?: string
          note?: string | null
          paid_on: string
        }
        Update: {
          amount?: number
          bank_reference?: string | null
          created_at?: string
          created_by?: string
          document_id?: string
          id?: string
          note?: string | null
          paid_on?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_financial_payments_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "admin_financial_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_financial_payments_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "admin_financial_payment_balances"
            referencedColumns: ["document_id"]
          },
        ]
      }
      admin_inventory_receipts: {
        Row: {
          item_id: string
          line_id: string
          quantity: number
          received_at: string
          received_by: string
          request_id: string
        }
        Insert: {
          item_id: string
          line_id: string
          quantity: number
          received_at?: string
          received_by: string
          request_id: string
        }
        Update: {
          item_id?: string
          line_id?: string
          quantity?: number
          received_at?: string
          received_by?: string
          request_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_inventory_receipts_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_inventory_receipts_line_id_fkey"
            columns: ["line_id"]
            isOneToOne: false
            referencedRelation: "admin_financial_lines"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_obligation_notifications: {
        Row: {
          delivered_at: string
          due_at: string
          obligation_id: string
          user_id: string
        }
        Insert: {
          delivered_at?: string
          due_at: string
          obligation_id: string
          user_id: string
        }
        Update: {
          delivered_at?: string
          due_at?: string
          obligation_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_obligation_notifications_obligation_id_fkey"
            columns: ["obligation_id"]
            isOneToOne: false
            referencedRelation: "admin_operational_obligations"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_operational_obligations: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          created_at: string
          created_by: string
          details: string
          due_at: string
          event_id: string | null
          id: string
          kind: string
          review_note: string
          status: string
          title: string
          updated_at: string
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          created_by?: string
          details?: string
          due_at: string
          event_id?: string | null
          id?: string
          kind: string
          review_note?: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          created_by?: string
          details?: string
          due_at?: string
          event_id?: string | null
          id?: string
          kind?: string
          review_note?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_operational_obligations_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_payment_reminders: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          body: string
          created_at: string
          created_by: string
          document_id: string
          id: string
          recipient_email: string
          reminder_number: number
          revision: number
          status: string
          subject: string
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          body: string
          created_at?: string
          created_by?: string
          document_id: string
          id?: string
          recipient_email: string
          reminder_number: number
          revision?: number
          status?: string
          subject: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          body?: string
          created_at?: string
          created_by?: string
          document_id?: string
          id?: string
          recipient_email?: string
          reminder_number?: number
          revision?: number
          status?: string
          subject?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_payment_reminders_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "admin_financial_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_payment_reminders_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "admin_financial_payment_balances"
            referencedColumns: ["document_id"]
          },
        ]
      }
      admin_provider_bank_settlement_items: {
        Row: {
          provider_transaction_id: string
          settlement_id: string
          signed_cents: number
        }
        Insert: {
          provider_transaction_id: string
          settlement_id: string
          signed_cents: number
        }
        Update: {
          provider_transaction_id?: string
          settlement_id?: string
          signed_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "admin_provider_bank_settlement_ite_provider_transaction_id_fkey"
            columns: ["provider_transaction_id"]
            isOneToOne: true
            referencedRelation: "admin_provider_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_provider_bank_settlement_items_settlement_id_fkey"
            columns: ["settlement_id"]
            isOneToOne: false
            referencedRelation: "admin_provider_bank_settlements"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_provider_bank_settlements: {
        Row: {
          approved_at: string
          approved_by: string
          bank_statement_id: string
          event_id: string
          fee_cents: number
          gross_cents: number
          id: string
          note: string
          payout_cents: number
          provider: string
        }
        Insert: {
          approved_at?: string
          approved_by: string
          bank_statement_id: string
          event_id: string
          fee_cents: number
          gross_cents: number
          id?: string
          note: string
          payout_cents: number
          provider: string
        }
        Update: {
          approved_at?: string
          approved_by?: string
          bank_statement_id?: string
          event_id?: string
          fee_cents?: number
          gross_cents?: number
          id?: string
          note?: string
          payout_cents?: number
          provider?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_provider_bank_settlements_bank_statement_id_fkey"
            columns: ["bank_statement_id"]
            isOneToOne: true
            referencedRelation: "admin_bank_statement_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_provider_bank_settlements_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_provider_event_mappings: {
        Row: {
          created_at: string
          created_by: string
          enabled: boolean
          event_id: string
          external_event_id: string
          id: string
          provider: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string
          enabled?: boolean
          event_id: string
          external_event_id: string
          id?: string
          provider: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string
          enabled?: boolean
          event_id?: string
          external_event_id?: string
          id?: string
          provider?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_provider_event_mappings_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_provider_transactions: {
        Row: {
          amount_cents: number
          category: string
          currency: string
          event_id: string
          external_event_id: string
          id: string
          imported_at: string
          imported_by: string
          mapping_id: string
          occurred_at: string
          provider: string
          sale_reference: string | null
          status: string
          transaction_id: string
        }
        Insert: {
          amount_cents: number
          category: string
          currency?: string
          event_id: string
          external_event_id: string
          id?: string
          imported_at?: string
          imported_by: string
          mapping_id: string
          occurred_at: string
          provider: string
          sale_reference?: string | null
          status: string
          transaction_id: string
        }
        Update: {
          amount_cents?: number
          category?: string
          currency?: string
          event_id?: string
          external_event_id?: string
          id?: string
          imported_at?: string
          imported_by?: string
          mapping_id?: string
          occurred_at?: string
          provider?: string
          sale_reference?: string | null
          status?: string
          transaction_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_provider_transactions_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_provider_transactions_mapping_id_fkey"
            columns: ["mapping_id"]
            isOneToOne: false
            referencedRelation: "admin_provider_event_mappings"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_role_modes: {
        Row: {
          active_role: string
          updated_at: string
          user_id: string
        }
        Insert: {
          active_role: string
          updated_at?: string
          user_id: string
        }
        Update: {
          active_role?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      admin_roster_proposals: {
        Row: {
          applied_at: string | null
          applied_by: string | null
          created_at: string
          created_by: string
          created_shift_id: string | null
          details: string
          event_id: string
          id: string
          plan_kind: string
          planned_overlap_allowed: boolean
          planned_role_name: string | null
          planned_shift_kind: string | null
          planned_user_id: string | null
          planned_workplace_id: string | null
          proposed_end: string
          proposed_start: string
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          target_shift_id: string | null
          title: string
          updated_at: string
        }
        Insert: {
          applied_at?: string | null
          applied_by?: string | null
          created_at?: string
          created_by?: string
          created_shift_id?: string | null
          details?: string
          event_id: string
          id?: string
          plan_kind?: string
          planned_overlap_allowed?: boolean
          planned_role_name?: string | null
          planned_shift_kind?: string | null
          planned_user_id?: string | null
          planned_workplace_id?: string | null
          proposed_end: string
          proposed_start: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          target_shift_id?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          applied_at?: string | null
          applied_by?: string | null
          created_at?: string
          created_by?: string
          created_shift_id?: string | null
          details?: string
          event_id?: string
          id?: string
          plan_kind?: string
          planned_overlap_allowed?: boolean
          planned_role_name?: string | null
          planned_shift_kind?: string | null
          planned_user_id?: string | null
          planned_workplace_id?: string | null
          proposed_end?: string
          proposed_start?: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          target_shift_id?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_roster_proposals_created_shift_id_fkey"
            columns: ["created_shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_roster_proposals_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_roster_proposals_planned_user_id_fkey"
            columns: ["planned_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_roster_proposals_planned_workplace_id_fkey"
            columns: ["planned_workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_roster_proposals_target_shift_id_fkey"
            columns: ["target_shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_ticket_imports: {
        Row: {
          created_at: string
          created_by: string
          event_id: string
          file_sha256: string
          gross_cents: number
          id: string
          inserted_rows: number
          payload_sha256: string
          quantity: number
          skipped_rows: number
          source: string
        }
        Insert: {
          created_at?: string
          created_by: string
          event_id: string
          file_sha256: string
          gross_cents: number
          id?: string
          inserted_rows: number
          payload_sha256: string
          quantity: number
          skipped_rows: number
          source: string
        }
        Update: {
          created_at?: string
          created_by?: string
          event_id?: string
          file_sha256?: string
          gross_cents?: number
          id?: string
          inserted_rows?: number
          payload_sha256?: string
          quantity?: number
          skipped_rows?: number
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_ticket_imports_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_ticket_sales: {
        Row: {
          currency: string
          event_id: string
          external_id: string
          gross_cents: number
          id: string
          import_id: string
          quantity: number
          sold_at: string
          source: string
        }
        Insert: {
          currency: string
          event_id: string
          external_id: string
          gross_cents: number
          id?: string
          import_id: string
          quantity: number
          sold_at: string
          source: string
        }
        Update: {
          currency?: string
          event_id?: string
          external_id?: string
          gross_cents?: number
          id?: string
          import_id?: string
          quantity?: number
          sold_at?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_ticket_sales_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_ticket_sales_import_id_fkey"
            columns: ["import_id"]
            isOneToOne: false
            referencedRelation: "admin_ticket_imports"
            referencedColumns: ["id"]
          },
        ]
      }
      administration_contract_signing_requests: {
        Row: {
          completed_at: string | null
          created_at: string
          dispatched_at: string | null
          document_id: string
          document_sha256: string
          document_type: string
          document_version: number
          envelope_id: string | null
          id: string
          recipient_email: string
          signed_pdf_path: string | null
          status: string
          updated_at: string
        }
        Insert: {
          completed_at?: string | null
          created_at?: string
          dispatched_at?: string | null
          document_id: string
          document_sha256: string
          document_type: string
          document_version: number
          envelope_id?: string | null
          id?: string
          recipient_email: string
          signed_pdf_path?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          dispatched_at?: string | null
          document_id?: string
          document_sha256?: string
          document_type?: string
          document_version?: number
          envelope_id?: string | null
          id?: string
          recipient_email?: string
          signed_pdf_path?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      artist_backstage_checklists: {
        Row: {
          artist_received: boolean
          artist_received_at: string | null
          created_at: string
          drinks: string | null
          drinks_ready: boolean
          drinks_ready_at: string | null
          event_id: string
          guestlist_entry_id: string
          hospitality_notes: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          artist_received?: boolean
          artist_received_at?: string | null
          created_at?: string
          drinks?: string | null
          drinks_ready?: boolean
          drinks_ready_at?: string | null
          event_id: string
          guestlist_entry_id: string
          hospitality_notes?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          artist_received?: boolean
          artist_received_at?: string | null
          created_at?: string
          drinks?: string | null
          drinks_ready?: boolean
          drinks_ready_at?: string | null
          event_id?: string
          guestlist_entry_id?: string
          hospitality_notes?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "artist_backstage_checklists_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "artist_backstage_checklists_guestlist_entry_id_fkey"
            columns: ["guestlist_entry_id"]
            isOneToOne: true
            referencedRelation: "event_guestlist_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "artist_backstage_checklists_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      artist_hospitality_items: {
        Row: {
          completed_at: string | null
          completed_by: string | null
          created_at: string
          created_by: string | null
          event_id: string
          guestlist_entry_id: string
          id: string
          is_done: boolean
          item_name: string
          notes: string | null
          quantity: number
          source: string
          source_document_name: string | null
          updated_at: string
        }
        Insert: {
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          created_by?: string | null
          event_id: string
          guestlist_entry_id: string
          id?: string
          is_done?: boolean
          item_name: string
          notes?: string | null
          quantity?: number
          source?: string
          source_document_name?: string | null
          updated_at?: string
        }
        Update: {
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          created_by?: string | null
          event_id?: string
          guestlist_entry_id?: string
          id?: string
          is_done?: boolean
          item_name?: string
          notes?: string | null
          quantity?: number
          source?: string
          source_document_name?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "artist_hospitality_items_completed_by_fkey"
            columns: ["completed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "artist_hospitality_items_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "artist_hospitality_items_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "artist_hospitality_items_guestlist_entry_id_fkey"
            columns: ["guestlist_entry_id"]
            isOneToOne: false
            referencedRelation: "event_guestlist_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      automation_rules: {
        Row: {
          action_key: string
          audience: string
          audit_enabled: boolean
          auto_action: boolean
          automation_key: string
          channels: string[]
          cooldown_minutes: number
          delay_minutes: number
          description: string
          enabled: boolean
          escalation_minutes: number | null
          label: string
          last_run_at: string | null
          max_retries: number
          reminder_minutes: number | null
          settings: Json
          trigger_key: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          action_key: string
          audience?: string
          audit_enabled?: boolean
          auto_action?: boolean
          automation_key: string
          channels?: string[]
          cooldown_minutes?: number
          delay_minutes?: number
          description: string
          enabled?: boolean
          escalation_minutes?: number | null
          label: string
          last_run_at?: string | null
          max_retries?: number
          reminder_minutes?: number | null
          settings?: Json
          trigger_key: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          action_key?: string
          audience?: string
          audit_enabled?: boolean
          auto_action?: boolean
          automation_key?: string
          channels?: string[]
          cooldown_minutes?: number
          delay_minutes?: number
          description?: string
          enabled?: boolean
          escalation_minutes?: number | null
          label?: string
          last_run_at?: string | null
          max_retries?: number
          reminder_minutes?: number | null
          settings?: Json
          trigger_key?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "automation_rules_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      break_sessions: {
        Row: {
          created_at: string
          end_time: string | null
          ended_at: string | null
          id: string
          start_time: string
          started_at: string
          user_id: string
          work_session_id: string
        }
        Insert: {
          created_at?: string
          end_time?: string | null
          ended_at?: string | null
          id?: string
          start_time: string
          started_at?: string
          user_id: string
          work_session_id: string
        }
        Update: {
          created_at?: string
          end_time?: string | null
          ended_at?: string | null
          id?: string
          start_time?: string
          started_at?: string
          user_id?: string
          work_session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "break_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "break_sessions_work_session_id_fkey"
            columns: ["work_session_id"]
            isOneToOne: false
            referencedRelation: "work_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      briefing_acknowledgements: {
        Row: {
          acknowledged_at: string
          briefing_id: string
          id: string
          user_id: string
          version: number
        }
        Insert: {
          acknowledged_at?: string
          briefing_id: string
          id?: string
          user_id: string
          version: number
        }
        Update: {
          acknowledged_at?: string
          briefing_id?: string
          id?: string
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "briefing_acknowledgements_briefing_id_fkey"
            columns: ["briefing_id"]
            isOneToOne: false
            referencedRelation: "briefings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "briefing_acknowledgements_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      briefings: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          event_id: string
          id: string
          required: boolean
          title: string
          updated_at: string
          version: number
          workplace_id: string | null
        }
        Insert: {
          body: string
          created_at?: string
          created_by?: string | null
          event_id: string
          id?: string
          required?: boolean
          title: string
          updated_at?: string
          version?: number
          workplace_id?: string | null
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          event_id?: string
          id?: string
          required?: boolean
          title?: string
          updated_at?: string
          version?: number
          workplace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "briefings_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "briefings_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "briefings_workplace_id_fkey"
            columns: ["workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_channels: {
        Row: {
          created_at: string
          event_id: string | null
          id: string
          kind: string
          name: string | null
          workplace_id: string | null
        }
        Insert: {
          created_at?: string
          event_id?: string | null
          id?: string
          kind: string
          name?: string | null
          workplace_id?: string | null
        }
        Update: {
          created_at?: string
          event_id?: string | null
          id?: string
          kind?: string
          name?: string | null
          workplace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "chat_channels_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_channels_workplace_id_fkey"
            columns: ["workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_members: {
        Row: {
          channel_id: string
          user_id: string
        }
        Insert: {
          channel_id: string
          user_id: string
        }
        Update: {
          channel_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_members_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "chat_channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      check_ins: {
        Row: {
          accuracy_m: number | null
          approved_at: string | null
          approved_by: string | null
          contact_confirmed: boolean | null
          created_at: string
          decided_at: string | null
          decided_by: string | null
          distance_m: number | null
          early_reason: string | null
          effective_start_at: string | null
          event_id: string
          gps_status: string
          id: string
          latitude: number | null
          longitude: number | null
          notes: string | null
          remote: boolean
          requested_at: string
          requested_role: string | null
          reviewer_kind: string | null
          selfie_path: string | null
          selfie_url: string | null
          shift_id: string | null
          status: string
          type: string
          user_id: string
          work_session_id: string | null
          workplace_id: string
        }
        Insert: {
          accuracy_m?: number | null
          approved_at?: string | null
          approved_by?: string | null
          contact_confirmed?: boolean | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          distance_m?: number | null
          early_reason?: string | null
          effective_start_at?: string | null
          event_id: string
          gps_status?: string
          id?: string
          latitude?: number | null
          longitude?: number | null
          notes?: string | null
          remote?: boolean
          requested_at?: string
          requested_role?: string | null
          reviewer_kind?: string | null
          selfie_path?: string | null
          selfie_url?: string | null
          shift_id?: string | null
          status?: string
          type: string
          user_id: string
          work_session_id?: string | null
          workplace_id: string
        }
        Update: {
          accuracy_m?: number | null
          approved_at?: string | null
          approved_by?: string | null
          contact_confirmed?: boolean | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          distance_m?: number | null
          early_reason?: string | null
          effective_start_at?: string | null
          event_id?: string
          gps_status?: string
          id?: string
          latitude?: number | null
          longitude?: number | null
          notes?: string | null
          remote?: boolean
          requested_at?: string
          requested_role?: string | null
          reviewer_kind?: string | null
          selfie_path?: string | null
          selfie_url?: string | null
          shift_id?: string | null
          status?: string
          type?: string
          user_id?: string
          work_session_id?: string | null
          workplace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "check_ins_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "check_ins_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "check_ins_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "check_ins_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "check_ins_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "check_ins_work_session_id_fkey"
            columns: ["work_session_id"]
            isOneToOne: false
            referencedRelation: "work_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "check_ins_workplace_id_fkey"
            columns: ["workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
        ]
      }
      check_outs: {
        Row: {
          contact_confirmed: boolean | null
          decided_at: string | null
          decided_by: string | null
          effective_end_at: string | null
          event_id: string
          id: string
          notes: string | null
          remote: boolean
          requested_at: string
          reviewer_kind: string | null
          shift_id: string | null
          status: string
          user_id: string
          work_session_id: string | null
          workplace_id: string | null
        }
        Insert: {
          contact_confirmed?: boolean | null
          decided_at?: string | null
          decided_by?: string | null
          effective_end_at?: string | null
          event_id: string
          id?: string
          notes?: string | null
          remote?: boolean
          requested_at?: string
          reviewer_kind?: string | null
          shift_id?: string | null
          status?: string
          user_id: string
          work_session_id?: string | null
          workplace_id?: string | null
        }
        Update: {
          contact_confirmed?: boolean | null
          decided_at?: string | null
          decided_by?: string | null
          effective_end_at?: string | null
          event_id?: string
          id?: string
          notes?: string | null
          remote?: boolean
          requested_at?: string
          reviewer_kind?: string | null
          shift_id?: string | null
          status?: string
          user_id?: string
          work_session_id?: string | null
          workplace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "check_outs_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "check_outs_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "check_outs_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "check_outs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "check_outs_work_session_id_fkey"
            columns: ["work_session_id"]
            isOneToOne: false
            referencedRelation: "work_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "check_outs_workplace_id_fkey"
            columns: ["workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
        ]
      }
      checklist_items: {
        Row: {
          checklist_id: string
          completed_at: string | null
          completed_by: string | null
          created_at: string
          id: string
          label: string
          photo_path: string | null
          required: boolean
          requires_photo: boolean
          sort_order: number
          updated_at: string
        }
        Insert: {
          checklist_id: string
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          id?: string
          label: string
          photo_path?: string | null
          required?: boolean
          requires_photo?: boolean
          sort_order?: number
          updated_at?: string
        }
        Update: {
          checklist_id?: string
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          id?: string
          label?: string
          photo_path?: string | null
          required?: boolean
          requires_photo?: boolean
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "checklist_items_checklist_id_fkey"
            columns: ["checklist_id"]
            isOneToOne: false
            referencedRelation: "operational_checklists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checklist_items_completed_by_fkey"
            columns: ["completed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      configuration_versions: {
        Row: {
          created_at: string
          created_by: string
          id: string
          kind: string
          note: string | null
          snapshot: Json
        }
        Insert: {
          created_at?: string
          created_by: string
          id?: string
          kind?: string
          note?: string | null
          snapshot: Json
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          kind?: string
          note?: string | null
          snapshot?: Json
        }
        Relationships: [
          {
            foreignKeyName: "configuration_versions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      crew_notifications: {
        Row: {
          body: string | null
          created_at: string
          dismissed_at: string | null
          id: string
          kind: string
          link: string | null
          read_at: string | null
          title: string
          user_id: string
        }
        Insert: {
          body?: string | null
          created_at?: string
          dismissed_at?: string | null
          id?: string
          kind?: string
          link?: string | null
          read_at?: string | null
          title: string
          user_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          dismissed_at?: string | null
          id?: string
          kind?: string
          link?: string | null
          read_at?: string | null
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "crew_notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      driver_sessions: {
        Row: {
          actual_km: number | null
          artist_arrival_notified_at: string | null
          created_at: string
          end_latitude: number | null
          end_longitude: number | null
          ended_at: string | null
          event_id: string
          expected_km: number | null
          id: string
          start_latitude: number | null
          start_longitude: number | null
          started_at: string
          task_id: string | null
          user_id: string
          work_session_id: string
        }
        Insert: {
          actual_km?: number | null
          artist_arrival_notified_at?: string | null
          created_at?: string
          end_latitude?: number | null
          end_longitude?: number | null
          ended_at?: string | null
          event_id: string
          expected_km?: number | null
          id?: string
          start_latitude?: number | null
          start_longitude?: number | null
          started_at?: string
          task_id?: string | null
          user_id: string
          work_session_id: string
        }
        Update: {
          actual_km?: number | null
          artist_arrival_notified_at?: string | null
          created_at?: string
          end_latitude?: number | null
          end_longitude?: number | null
          ended_at?: string | null
          event_id?: string
          expected_km?: number | null
          id?: string
          start_latitude?: number | null
          start_longitude?: number | null
          started_at?: string
          task_id?: string | null
          user_id?: string
          work_session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "driver_sessions_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "driver_sessions_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "driver_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "driver_sessions_work_session_id_fkey"
            columns: ["work_session_id"]
            isOneToOne: false
            referencedRelation: "work_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      driver_task_details: {
        Row: {
          address: string
          completed_at: string | null
          created_at: string
          direction: string
          estimated_drive_minutes: number | null
          eta_at: string | null
          expected_km: number | null
          guestlist_entry_id: string | null
          notified_at: string | null
          notify_at: string | null
          passenger_name: string
          passenger_phone: string
          scheduled_at: string
          status: string
          task_id: string
        }
        Insert: {
          address: string
          completed_at?: string | null
          created_at?: string
          direction: string
          estimated_drive_minutes?: number | null
          eta_at?: string | null
          expected_km?: number | null
          guestlist_entry_id?: string | null
          notified_at?: string | null
          notify_at?: string | null
          passenger_name: string
          passenger_phone: string
          scheduled_at: string
          status?: string
          task_id: string
        }
        Update: {
          address?: string
          completed_at?: string | null
          created_at?: string
          direction?: string
          estimated_drive_minutes?: number | null
          eta_at?: string | null
          expected_km?: number | null
          guestlist_entry_id?: string | null
          notified_at?: string | null
          notify_at?: string | null
          passenger_name?: string
          passenger_phone?: string
          scheduled_at?: string
          status?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "driver_task_details_guestlist_entry_id_fkey"
            columns: ["guestlist_entry_id"]
            isOneToOne: false
            referencedRelation: "event_guestlist_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "driver_task_details_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: true
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      event_availability: {
        Row: {
          available_from: string | null
          available_until: string | null
          breakdown_available: boolean | null
          decline_reason: string | null
          event_id: string
          notes: string | null
          queue_joined_at: string | null
          responded_at: string
          response: string
          setup_available: boolean | null
          updated_at: string
          user_id: string
        }
        Insert: {
          available_from?: string | null
          available_until?: string | null
          breakdown_available?: boolean | null
          decline_reason?: string | null
          event_id: string
          notes?: string | null
          queue_joined_at?: string | null
          responded_at?: string
          response: string
          setup_available?: boolean | null
          updated_at?: string
          user_id: string
        }
        Update: {
          available_from?: string | null
          available_until?: string | null
          breakdown_available?: boolean | null
          decline_reason?: string | null
          event_id?: string
          notes?: string | null
          queue_joined_at?: string | null
          responded_at?: string
          response?: string
          setup_available?: boolean | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_availability_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_availability_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      event_documents: {
        Row: {
          audience: string
          created_at: string
          description: string | null
          event_id: string
          file_name: string
          file_size_bytes: number
          id: string
          is_active: boolean
          kind: string
          mime_type: string
          offline_critical: boolean
          storage_path: string
          title: string
          updated_at: string
          uploaded_by: string
          workplace_id: string | null
        }
        Insert: {
          audience: string
          created_at?: string
          description?: string | null
          event_id: string
          file_name: string
          file_size_bytes: number
          id?: string
          is_active?: boolean
          kind: string
          mime_type: string
          offline_critical?: boolean
          storage_path: string
          title: string
          updated_at?: string
          uploaded_by: string
          workplace_id?: string | null
        }
        Update: {
          audience?: string
          created_at?: string
          description?: string | null
          event_id?: string
          file_name?: string
          file_size_bytes?: number
          id?: string
          is_active?: boolean
          kind?: string
          mime_type?: string
          offline_critical?: boolean
          storage_path?: string
          title?: string
          updated_at?: string
          uploaded_by?: string
          workplace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "event_documents_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_documents_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_documents_workplace_id_fkey"
            columns: ["workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
        ]
      }
      event_emergency_information: {
        Row: {
          assembly_point: string | null
          emergency_number: string
          event_id: string
          first_aid_contact: string | null
          procedure: string | null
          security_contact: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          assembly_point?: string | null
          emergency_number?: string
          event_id: string
          first_aid_contact?: string | null
          procedure?: string | null
          security_contact?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          assembly_point?: string | null
          emergency_number?: string
          event_id?: string
          first_aid_contact?: string | null
          procedure?: string | null
          security_contact?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "event_emergency_information_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: true
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_emergency_information_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      event_guestlist_entries: {
        Row: {
          arrival_notified_at: string | null
          created_at: string
          created_by: string | null
          entry_type: string
          event_id: string
          id: string
          is_active: boolean
          last_checked_in_at: string | null
          last_checked_in_by: string | null
          name: string
          notes: string | null
          source: string
          source_document_name: string | null
          spots_checked_in: number
          spots_total: number
          updated_at: string
        }
        Insert: {
          arrival_notified_at?: string | null
          created_at?: string
          created_by?: string | null
          entry_type?: string
          event_id: string
          id?: string
          is_active?: boolean
          last_checked_in_at?: string | null
          last_checked_in_by?: string | null
          name: string
          notes?: string | null
          source?: string
          source_document_name?: string | null
          spots_checked_in?: number
          spots_total?: number
          updated_at?: string
        }
        Update: {
          arrival_notified_at?: string | null
          created_at?: string
          created_by?: string | null
          entry_type?: string
          event_id?: string
          id?: string
          is_active?: boolean
          last_checked_in_at?: string | null
          last_checked_in_by?: string | null
          name?: string
          notes?: string | null
          source?: string
          source_document_name?: string | null
          spots_checked_in?: number
          spots_total?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_guestlist_entries_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_guestlist_entries_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_guestlist_entries_last_checked_in_by_fkey"
            columns: ["last_checked_in_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      event_guestlist_settings: {
        Row: {
          backstage_workplace_id: string | null
          event_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          backstage_workplace_id?: string | null
          event_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          backstage_workplace_id?: string | null
          event_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "event_guestlist_settings_backstage_workplace_id_fkey"
            columns: ["backstage_workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_guestlist_settings_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: true
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_guestlist_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      event_members: {
        Row: {
          created_at: string
          event_id: string
          event_role: string
          id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          event_id: string
          event_role?: string
          id?: string
          user_id: string
        }
        Update: {
          created_at?: string
          event_id?: string
          event_role?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_members_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      event_onboarding_progress: {
        Row: {
          completed_at: string
          event_id: string
          step: string
          user_id: string
        }
        Insert: {
          completed_at?: string
          event_id: string
          step: string
          user_id: string
        }
        Update: {
          completed_at?: string
          event_id?: string
          step?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_onboarding_progress_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_onboarding_progress_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      event_report_snapshots: {
        Row: {
          event_id: string
          generated_at: string
          generated_by: string | null
          generation_kind: string
          id: string
          snapshot: Json
        }
        Insert: {
          event_id: string
          generated_at?: string
          generated_by?: string | null
          generation_kind?: string
          id?: string
          snapshot: Json
        }
        Update: {
          event_id?: string
          generated_at?: string
          generated_by?: string | null
          generation_kind?: string
          id?: string
          snapshot?: Json
        }
        Relationships: [
          {
            foreignKeyName: "event_report_snapshots_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_report_snapshots_generated_by_fkey"
            columns: ["generated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      event_templates: {
        Row: {
          configuration: Json
          created_at: string
          created_by: string | null
          id: string
          name: string
          sections: string[]
          source_event_id: string | null
          updated_at: string
        }
        Insert: {
          configuration?: Json
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          sections?: string[]
          source_event_id?: string | null
          updated_at?: string
        }
        Update: {
          configuration?: Json
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          sections?: string[]
          source_event_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_templates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_templates_source_event_id_fkey"
            columns: ["source_event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          address: string | null
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          checkin_radius_m: number
          created_at: string
          created_by: string | null
          description: string | null
          end_at: string
          end_date: string
          facebook_event_url: string | null
          gps_coordinates: unknown
          id: string
          image_url: string | null
          latitude: number | null
          location: string | null
          longitude: number | null
          max_joiners: number | null
          name: string
          onboarding_required: boolean
          pre_archive_status: string | null
          registration_deadline: string | null
          restored_at: string | null
          restored_by: string | null
          start_at: string
          start_date: string
          status: string
          timezone: string
          updated_at: string
          venue: string | null
        }
        Insert: {
          address?: string | null
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          checkin_radius_m?: number
          created_at?: string
          created_by?: string | null
          description?: string | null
          end_at: string
          end_date: string
          facebook_event_url?: string | null
          gps_coordinates?: unknown
          id?: string
          image_url?: string | null
          latitude?: number | null
          location?: string | null
          longitude?: number | null
          max_joiners?: number | null
          name: string
          onboarding_required?: boolean
          pre_archive_status?: string | null
          registration_deadline?: string | null
          restored_at?: string | null
          restored_by?: string | null
          start_at: string
          start_date: string
          status?: string
          timezone?: string
          updated_at?: string
          venue?: string | null
        }
        Update: {
          address?: string | null
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          checkin_radius_m?: number
          created_at?: string
          created_by?: string | null
          description?: string | null
          end_at?: string
          end_date?: string
          facebook_event_url?: string | null
          gps_coordinates?: unknown
          id?: string
          image_url?: string | null
          latitude?: number | null
          location?: string | null
          longitude?: number | null
          max_joiners?: number | null
          name?: string
          onboarding_required?: boolean
          pre_archive_status?: string | null
          registration_deadline?: string | null
          restored_at?: string | null
          restored_by?: string | null
          start_at?: string
          start_date?: string
          status?: string
          timezone?: string
          updated_at?: string
          venue?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "events_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_restored_by_fkey"
            columns: ["restored_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      feature_rollouts: {
        Row: {
          audience: string
          enabled: boolean
          feature_key: string
          notes: string | null
          rollout_percentage: number
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          audience?: string
          enabled?: boolean
          feature_key: string
          notes?: string | null
          rollout_percentage?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          audience?: string
          enabled?: boolean
          feature_key?: string
          notes?: string | null
          rollout_percentage?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "feature_rollouts_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      incidents: {
        Row: {
          acknowledged_at: string | null
          acknowledged_by: string | null
          action_taken: string | null
          category: string
          created_at: string
          description: string
          escalated_at: string | null
          escalation_reason: string | null
          event_id: string | null
          gps_accuracy_m: number | null
          gps_coordinates: unknown
          id: string
          latitude: number | null
          longitude: number | null
          message: string
          people_involved: string | null
          photo_path: string | null
          photo_url: string | null
          reporter_id: string
          resolution_notes: string | null
          resolved_at: string | null
          resolved_by: string | null
          responsible_lead_id: string | null
          status: string
          updated_at: string
          urgency: string
          user_id: string
          workplace_id: string | null
        }
        Insert: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          action_taken?: string | null
          category?: string
          created_at?: string
          description: string
          escalated_at?: string | null
          escalation_reason?: string | null
          event_id?: string | null
          gps_accuracy_m?: number | null
          gps_coordinates?: unknown
          id?: string
          latitude?: number | null
          longitude?: number | null
          message: string
          people_involved?: string | null
          photo_path?: string | null
          photo_url?: string | null
          reporter_id: string
          resolution_notes?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          responsible_lead_id?: string | null
          status?: string
          updated_at?: string
          urgency?: string
          user_id: string
          workplace_id?: string | null
        }
        Update: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          action_taken?: string | null
          category?: string
          created_at?: string
          description?: string
          escalated_at?: string | null
          escalation_reason?: string | null
          event_id?: string | null
          gps_accuracy_m?: number | null
          gps_coordinates?: unknown
          id?: string
          latitude?: number | null
          longitude?: number | null
          message?: string
          people_involved?: string | null
          photo_path?: string | null
          photo_url?: string | null
          reporter_id?: string
          resolution_notes?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          responsible_lead_id?: string | null
          status?: string
          updated_at?: string
          urgency?: string
          user_id?: string
          workplace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "incidents_acknowledged_by_fkey"
            columns: ["acknowledged_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "incidents_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "incidents_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "incidents_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "incidents_responsible_lead_id_fkey"
            columns: ["responsible_lead_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "incidents_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "incidents_workplace_id_fkey"
            columns: ["workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_issues: {
        Row: {
          closed_at: string | null
          event_id: string
          id: string
          issued_at: string
          issued_by: string
          item_id: string
          notes: string | null
          outstanding_quantity: number
          quantity: number
          updated_at: string
          user_id: string
          workplace_id: string
        }
        Insert: {
          closed_at?: string | null
          event_id: string
          id?: string
          issued_at?: string
          issued_by: string
          item_id: string
          notes?: string | null
          outstanding_quantity: number
          quantity: number
          updated_at?: string
          user_id: string
          workplace_id: string
        }
        Update: {
          closed_at?: string | null
          event_id?: string
          id?: string
          issued_at?: string
          issued_by?: string
          item_id?: string
          notes?: string | null
          outstanding_quantity?: number
          quantity?: number
          updated_at?: string
          user_id?: string
          workplace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_issues_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_issues_issued_by_fkey"
            columns: ["issued_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_issues_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_issues_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_issues_workplace_id_fkey"
            columns: ["workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_items: {
        Row: {
          asset_code: string | null
          asset_notes: string | null
          available_quantity: number
          barcode: string | null
          catalog_item_id: string | null
          category: string | null
          created_at: string
          created_by: string
          damaged_quantity: number
          event_id: string
          id: string
          is_active: boolean
          issued_quantity: number
          item_kind: string
          last_maintenance_at: string | null
          location_label: string | null
          maintenance_due_at: string | null
          missing_quantity: number
          name: string
          photo_path: string | null
          purchase_date: string | null
          reorder_threshold: number
          sale_category: string | null
          sale_enabled: boolean
          sale_price_cents: number | null
          serial_number: string | null
          total_quantity: number
          unit_cost_cents: number | null
          updated_at: string
          workplace_id: string
        }
        Insert: {
          asset_code?: string | null
          asset_notes?: string | null
          available_quantity: number
          barcode?: string | null
          catalog_item_id?: string | null
          category?: string | null
          created_at?: string
          created_by: string
          damaged_quantity?: number
          event_id: string
          id?: string
          is_active?: boolean
          issued_quantity?: number
          item_kind?: string
          last_maintenance_at?: string | null
          location_label?: string | null
          maintenance_due_at?: string | null
          missing_quantity?: number
          name: string
          photo_path?: string | null
          purchase_date?: string | null
          reorder_threshold?: number
          sale_category?: string | null
          sale_enabled?: boolean
          sale_price_cents?: number | null
          serial_number?: string | null
          total_quantity: number
          unit_cost_cents?: number | null
          updated_at?: string
          workplace_id: string
        }
        Update: {
          asset_code?: string | null
          asset_notes?: string | null
          available_quantity?: number
          barcode?: string | null
          catalog_item_id?: string | null
          category?: string | null
          created_at?: string
          created_by?: string
          damaged_quantity?: number
          event_id?: string
          id?: string
          is_active?: boolean
          issued_quantity?: number
          item_kind?: string
          last_maintenance_at?: string | null
          location_label?: string | null
          maintenance_due_at?: string | null
          missing_quantity?: number
          name?: string
          photo_path?: string | null
          purchase_date?: string | null
          reorder_threshold?: number
          sale_category?: string | null
          sale_enabled?: boolean
          sale_price_cents?: number | null
          serial_number?: string | null
          total_quantity?: number
          unit_cost_cents?: number | null
          updated_at?: string
          workplace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_items_catalog_item_id_fkey"
            columns: ["catalog_item_id"]
            isOneToOne: false
            referencedRelation: "workplace_catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_items_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_items_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_items_workplace_id_fkey"
            columns: ["workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_movements: {
        Row: {
          actor_id: string
          created_at: string
          event_id: string
          id: string
          issue_id: string | null
          item_id: string
          movement_type: string
          notes: string | null
          quantity: number
          target_user_id: string | null
          workplace_id: string
        }
        Insert: {
          actor_id: string
          created_at?: string
          event_id: string
          id?: string
          issue_id?: string | null
          item_id: string
          movement_type: string
          notes?: string | null
          quantity: number
          target_user_id?: string | null
          workplace_id: string
        }
        Update: {
          actor_id?: string
          created_at?: string
          event_id?: string
          id?: string
          issue_id?: string | null
          item_id?: string
          movement_type?: string
          notes?: string | null
          quantity?: number
          target_user_id?: string | null
          workplace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_movements_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_movements_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_movements_issue_id_fkey"
            columns: ["issue_id"]
            isOneToOne: false
            referencedRelation: "inventory_issues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_movements_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_movements_target_user_id_fkey"
            columns: ["target_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_movements_workplace_id_fkey"
            columns: ["workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_settlement_requests: {
        Row: {
          condition: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          event_id: string
          id: string
          issue_id: string
          notes: string | null
          quantity: number
          status: string
          updated_at: string
          user_id: string
          workplace_id: string
        }
        Insert: {
          condition: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          event_id: string
          id?: string
          issue_id: string
          notes?: string | null
          quantity: number
          status?: string
          updated_at?: string
          user_id: string
          workplace_id: string
        }
        Update: {
          condition?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          event_id?: string
          id?: string
          issue_id?: string
          notes?: string | null
          quantity?: number
          status?: string
          updated_at?: string
          user_id?: string
          workplace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_settlement_requests_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_settlement_requests_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_settlement_requests_issue_id_fkey"
            columns: ["issue_id"]
            isOneToOne: false
            referencedRelation: "inventory_issues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_settlement_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_settlement_requests_workplace_id_fkey"
            columns: ["workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
        ]
      }
      knowledge_articles: {
        Row: {
          body: string
          category: string | null
          created_at: string
          created_by: string
          event_id: string | null
          id: string
          is_published: boolean
          offline_critical: boolean
          title: string
          updated_at: string
          workplace_id: string | null
        }
        Insert: {
          body: string
          category?: string | null
          created_at?: string
          created_by: string
          event_id?: string | null
          id?: string
          is_published?: boolean
          offline_critical?: boolean
          title: string
          updated_at?: string
          workplace_id?: string | null
        }
        Update: {
          body?: string
          category?: string | null
          created_at?: string
          created_by?: string
          event_id?: string | null
          id?: string
          is_published?: boolean
          offline_critical?: boolean
          title?: string
          updated_at?: string
          workplace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "knowledge_articles_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "knowledge_articles_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "knowledge_articles_workplace_id_fkey"
            columns: ["workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
        ]
      }
      message_attachments: {
        Row: {
          created_at: string
          file_url: string
          id: string
          message_id: string
          mime_type: string | null
          storage_path: string | null
        }
        Insert: {
          created_at?: string
          file_url: string
          id?: string
          message_id: string
          mime_type?: string | null
          storage_path?: string | null
        }
        Update: {
          created_at?: string
          file_url?: string
          id?: string
          message_id?: string
          mime_type?: string | null
          storage_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "message_attachments_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          body: string | null
          channel_id: string | null
          content: string | null
          created_at: string
          event_id: string | null
          id: string
          mentioned_user_ids: string[]
          moderated_at: string | null
          moderated_by: string | null
          reply_to_message_id: string | null
          sender_id: string | null
          user_id: string
          workplace_id: string | null
        }
        Insert: {
          body?: string | null
          channel_id?: string | null
          content?: string | null
          created_at?: string
          event_id?: string | null
          id?: string
          mentioned_user_ids?: string[]
          moderated_at?: string | null
          moderated_by?: string | null
          reply_to_message_id?: string | null
          sender_id?: string | null
          user_id: string
          workplace_id?: string | null
        }
        Update: {
          body?: string | null
          channel_id?: string | null
          content?: string | null
          created_at?: string
          event_id?: string | null
          id?: string
          mentioned_user_ids?: string[]
          moderated_at?: string | null
          moderated_by?: string | null
          reply_to_message_id?: string | null
          sender_id?: string | null
          user_id?: string
          workplace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "messages_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "chat_channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_moderated_by_fkey"
            columns: ["moderated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_reply_to_message_id_fkey"
            columns: ["reply_to_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_workplace_id_fkey"
            columns: ["workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
        ]
      }
      offline_operation_records: {
        Row: {
          attempts: number
          created_at: string
          id: string
          last_error: string | null
          operation_type: string
          payload: Json
          result: Json | null
          status: string
          synced_at: string | null
          user_id: string
        }
        Insert: {
          attempts?: number
          created_at?: string
          id: string
          last_error?: string | null
          operation_type: string
          payload: Json
          result?: Json | null
          status?: string
          synced_at?: string | null
          user_id: string
        }
        Update: {
          attempts?: number
          created_at?: string
          id?: string
          last_error?: string | null
          operation_type?: string
          payload?: Json
          result?: Json | null
          status?: string
          synced_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "offline_operation_records_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      operational_checklist_template_items: {
        Row: {
          created_at: string
          id: string
          label: string
          required: boolean
          requires_photo: boolean
          sort_order: number
          template_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          label: string
          required?: boolean
          requires_photo?: boolean
          sort_order?: number
          template_id: string
        }
        Update: {
          created_at?: string
          id?: string
          label?: string
          required?: boolean
          requires_photo?: boolean
          sort_order?: number
          template_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "operational_checklist_template_items_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "operational_checklist_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      operational_checklist_templates: {
        Row: {
          catalog_workplace_id: string | null
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          is_active: boolean
          kind: string
          title: string
          updated_at: string
        }
        Insert: {
          catalog_workplace_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          kind: string
          title: string
          updated_at?: string
        }
        Update: {
          catalog_workplace_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          kind?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "operational_checklist_templates_catalog_workplace_id_fkey"
            columns: ["catalog_workplace_id"]
            isOneToOne: false
            referencedRelation: "workplace_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operational_checklist_templates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      operational_checklists: {
        Row: {
          completed_at: string | null
          completed_by: string | null
          created_at: string
          created_by: string
          description: string | null
          event_id: string
          id: string
          kind: string
          status: string
          title: string
          updated_at: string
          workplace_id: string
        }
        Insert: {
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          created_by: string
          description?: string | null
          event_id: string
          id?: string
          kind: string
          status?: string
          title: string
          updated_at?: string
          workplace_id: string
        }
        Update: {
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          created_by?: string
          description?: string | null
          event_id?: string
          id?: string
          kind?: string
          status?: string
          title?: string
          updated_at?: string
          workplace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "operational_checklists_completed_by_fkey"
            columns: ["completed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operational_checklists_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operational_checklists_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operational_checklists_workplace_id_fkey"
            columns: ["workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
        ]
      }
      personal_instruction_acknowledgements: {
        Row: {
          acknowledged_at: string
          id: string
          instruction_id: string
          user_id: string
          version: number
        }
        Insert: {
          acknowledged_at?: string
          id?: string
          instruction_id: string
          user_id: string
          version: number
        }
        Update: {
          acknowledged_at?: string
          id?: string
          instruction_id?: string
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "personal_instruction_acknowledgements_instruction_id_fkey"
            columns: ["instruction_id"]
            isOneToOne: false
            referencedRelation: "personal_instructions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_instruction_acknowledgements_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      personal_instructions: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          event_id: string
          id: string
          required: boolean
          title: string
          updated_at: string
          user_id: string
          version: number
          workplace_id: string | null
        }
        Insert: {
          body: string
          created_at?: string
          created_by?: string | null
          event_id: string
          id?: string
          required?: boolean
          title: string
          updated_at?: string
          user_id: string
          version?: number
          workplace_id?: string | null
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          event_id?: string
          id?: string
          required?: boolean
          title?: string
          updated_at?: string
          user_id?: string
          version?: number
          workplace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "personal_instructions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_instructions_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_instructions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_instructions_workplace_id_fkey"
            columns: ["workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
        ]
      }
      planning_recommendations: {
        Row: {
          applied_shift_id: string | null
          created_at: string
          created_by: string
          event_id: string
          id: string
          reasons: Json
          recommended_user_id: string
          role_name: string
          scheduled_end: string
          scheduled_start: string
          score: number
          status: string
          updated_at: string
          workplace_id: string
        }
        Insert: {
          applied_shift_id?: string | null
          created_at?: string
          created_by: string
          event_id: string
          id?: string
          reasons?: Json
          recommended_user_id: string
          role_name?: string
          scheduled_end: string
          scheduled_start: string
          score?: number
          status?: string
          updated_at?: string
          workplace_id: string
        }
        Update: {
          applied_shift_id?: string | null
          created_at?: string
          created_by?: string
          event_id?: string
          id?: string
          reasons?: Json
          recommended_user_id?: string
          role_name?: string
          scheduled_end?: string
          scheduled_start?: string
          score?: number
          status?: string
          updated_at?: string
          workplace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "planning_recommendations_applied_shift_id_fkey"
            columns: ["applied_shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "planning_recommendations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "planning_recommendations_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "planning_recommendations_recommended_user_id_fkey"
            columns: ["recommended_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "planning_recommendations_workplace_id_fkey"
            columns: ["workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
        ]
      }
      portal_role_assignments: {
        Row: {
          approved: boolean
          approved_at: string | null
          approved_by: string | null
          created_at: string
          id: string
          portal: string
          revoked_at: string | null
          role: string
          user_id: string
        }
        Insert: {
          approved?: boolean
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          id?: string
          portal: string
          revoked_at?: string | null
          role: string
          user_id: string
        }
        Update: {
          approved?: boolean
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          id?: string
          portal?: string
          revoked_at?: string | null
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "portal_role_assignments_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_role_assignments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          account_blocked: boolean
          app_profile_completed_at: string | null
          app_profile_required: boolean
          approved: boolean
          approved_before_block: boolean | null
          blocked_at: string | null
          blocked_by: string | null
          blocked_reason: string | null
          date_of_birth: string | null
          full_name: string | null
          home_address: string | null
          iban: string | null
          id: string
          national_register_number: string | null
          phone_number: string | null
          preferred_workplace_id: string | null
          profile_photo_url: string | null
          role: string
          updated_at: string | null
        }
        Insert: {
          account_blocked?: boolean
          app_profile_completed_at?: string | null
          app_profile_required?: boolean
          approved?: boolean
          approved_before_block?: boolean | null
          blocked_at?: string | null
          blocked_by?: string | null
          blocked_reason?: string | null
          date_of_birth?: string | null
          full_name?: string | null
          home_address?: string | null
          iban?: string | null
          id: string
          national_register_number?: string | null
          phone_number?: string | null
          preferred_workplace_id?: string | null
          profile_photo_url?: string | null
          role?: string
          updated_at?: string | null
        }
        Update: {
          account_blocked?: boolean
          app_profile_completed_at?: string | null
          app_profile_required?: boolean
          approved?: boolean
          approved_before_block?: boolean | null
          blocked_at?: string | null
          blocked_by?: string | null
          blocked_reason?: string | null
          date_of_birth?: string | null
          full_name?: string | null
          home_address?: string | null
          iban?: string | null
          id?: string
          national_register_number?: string | null
          phone_number?: string | null
          preferred_workplace_id?: string | null
          profile_photo_url?: string | null
          role?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_blocked_by_fkey"
            columns: ["blocked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_preferred_workplace_id_fkey"
            columns: ["preferred_workplace_id"]
            isOneToOne: false
            referencedRelation: "workplace_catalog"
            referencedColumns: ["id"]
          },
        ]
      }
      promotion_chat_messages: {
        Row: {
          body: string
          created_at: string
          id: string
          reply_to_message_id: string | null
          room: string
          sender_id: string
        }
        Insert: {
          body: string
          created_at?: string
          id?: string
          reply_to_message_id?: string | null
          room: string
          sender_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          reply_to_message_id?: string | null
          room?: string
          sender_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "promotion_chat_messages_reply_to_message_id_fkey"
            columns: ["reply_to_message_id"]
            isOneToOne: false
            referencedRelation: "promotion_chat_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promotion_chat_messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      promotion_discipline: {
        Row: {
          blocked_until: string | null
          permanently_blocked: boolean
          strikes: number
          suspension_count: number
          updated_at: string
          user_id: string
        }
        Insert: {
          blocked_until?: string | null
          permanently_blocked?: boolean
          strikes?: number
          suspension_count?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          blocked_until?: string | null
          permanently_blocked?: boolean
          strikes?: number
          suspension_count?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "promotion_discipline_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      promotion_evidence: {
        Row: {
          assignment_id: string
          evidence_sha256: string
          id: string
          reference_sha256: string | null
          reference_source: string | null
          storage_path: string
          submitted_at: string
          submitted_by: string
          verification_details: Json
          verification_status: string
          verified_at: string | null
        }
        Insert: {
          assignment_id: string
          evidence_sha256: string
          id?: string
          reference_sha256?: string | null
          reference_source?: string | null
          storage_path: string
          submitted_at?: string
          submitted_by: string
          verification_details?: Json
          verification_status?: string
          verified_at?: string | null
        }
        Update: {
          assignment_id?: string
          evidence_sha256?: string
          id?: string
          reference_sha256?: string | null
          reference_source?: string | null
          storage_path?: string
          submitted_at?: string
          submitted_by?: string
          verification_details?: Json
          verification_status?: string
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "promotion_evidence_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "task_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promotion_evidence_submitted_by_fkey"
            columns: ["submitted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      promotion_reference_media: {
        Row: {
          created_at: string
          created_by: string
          id: string
          sha256: string
          storage_path: string
          task_id: string
        }
        Insert: {
          created_at?: string
          created_by: string
          id?: string
          sha256: string
          storage_path: string
          task_id: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          sha256?: string
          storage_path?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "promotion_reference_media_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promotion_reference_media_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      promotion_violations: {
        Row: {
          created_at: string
          details: string
          id: string
          reason: string
          recorded_by: string
          task_assignment_id: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          details: string
          id?: string
          reason: string
          recorded_by: string
          task_assignment_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          details?: string
          id?: string
          reason?: string
          recorded_by?: string
          task_assignment_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "promotion_violations_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promotion_violations_task_assignment_id_fkey"
            columns: ["task_assignment_id"]
            isOneToOne: false
            referencedRelation: "task_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promotion_violations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth_key: string
          created_at: string
          enabled: boolean
          endpoint: string
          id: string
          locale: string
          p256dh: string
          updated_at: string
          user_agent: string | null
          user_id: string
        }
        Insert: {
          auth_key: string
          created_at?: string
          enabled?: boolean
          endpoint: string
          id?: string
          locale?: string
          p256dh: string
          updated_at?: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth_key?: string
          created_at?: string
          enabled?: boolean
          endpoint?: string
          id?: string
          locale?: string
          p256dh?: string
          updated_at?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      qr_resources: {
        Row: {
          active: boolean
          code: string
          created_at: string
          created_by: string
          event_id: string | null
          id: string
          resource_id: string | null
          resource_type: string
          route: string
          title: string
          updated_at: string
          workplace_id: string | null
        }
        Insert: {
          active?: boolean
          code?: string
          created_at?: string
          created_by: string
          event_id?: string | null
          id?: string
          resource_id?: string | null
          resource_type: string
          route: string
          title: string
          updated_at?: string
          workplace_id?: string | null
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          created_by?: string
          event_id?: string | null
          id?: string
          resource_id?: string | null
          resource_type?: string
          route?: string
          title?: string
          updated_at?: string
          workplace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "qr_resources_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "qr_resources_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "qr_resources_workplace_id_fkey"
            columns: ["workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
        ]
      }
      recovery_checks: {
        Row: {
          check_type: string
          checked_at: string
          details: Json
          id: string
          status: string
        }
        Insert: {
          check_type: string
          checked_at?: string
          details?: Json
          id?: string
          status: string
        }
        Update: {
          check_type?: string
          checked_at?: string
          details?: Json
          id?: string
          status?: string
        }
        Relationships: []
      }
      responsible_assignments: {
        Row: {
          assigned_by: string | null
          created_at: string
          event_id: string
          id: string
          user_id: string
          workplace_id: string
        }
        Insert: {
          assigned_by?: string | null
          created_at?: string
          event_id: string
          id?: string
          user_id: string
          workplace_id: string
        }
        Update: {
          assigned_by?: string | null
          created_at?: string
          event_id?: string
          id?: string
          user_id?: string
          workplace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "responsible_assignments_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "responsible_assignments_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "responsible_assignments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "responsible_assignments_workplace_id_fkey"
            columns: ["workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
        ]
      }
      role_ui_rules: {
        Row: {
          condition_key: string
          enabled: boolean
          feature_key: string
          group_key: string
          label: string
          role: string
          settings: Json
          sort_order: number
          updated_at: string
          updated_by: string | null
          visible: boolean
        }
        Insert: {
          condition_key?: string
          enabled?: boolean
          feature_key: string
          group_key?: string
          label: string
          role: string
          settings?: Json
          sort_order?: number
          updated_at?: string
          updated_by?: string | null
          visible?: boolean
        }
        Update: {
          condition_key?: string
          enabled?: boolean
          feature_key?: string
          group_key?: string
          label?: string
          role?: string
          settings?: Json
          sort_order?: number
          updated_at?: string
          updated_by?: string | null
          visible?: boolean
        }
        Relationships: []
      }
      sales_registers: {
        Row: {
          event_id: string
          opened_at: string
          opened_by: string | null
          opening_cash_cents: number
          updated_at: string
          workplace_id: string
        }
        Insert: {
          event_id: string
          opened_at?: string
          opened_by?: string | null
          opening_cash_cents?: number
          updated_at?: string
          workplace_id: string
        }
        Update: {
          event_id?: string
          opened_at?: string
          opened_by?: string | null
          opening_cash_cents?: number
          updated_at?: string
          workplace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sales_registers_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_registers_opened_by_fkey"
            columns: ["opened_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_registers_workplace_id_fkey"
            columns: ["workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_transactions: {
        Row: {
          created_at: string
          event_id: string
          id: string
          inventory_item_id: string
          notes: string | null
          original_sale_id: string | null
          payment_method: string
          product_name: string
          quantity: number
          sale_category: string
          seller_id: string | null
          total_cents: number | null
          transaction_type: string
          unit_price_cents: number
          workplace_id: string
        }
        Insert: {
          created_at?: string
          event_id: string
          id?: string
          inventory_item_id: string
          notes?: string | null
          original_sale_id?: string | null
          payment_method: string
          product_name: string
          quantity: number
          sale_category: string
          seller_id?: string | null
          total_cents?: number | null
          transaction_type?: string
          unit_price_cents: number
          workplace_id: string
        }
        Update: {
          created_at?: string
          event_id?: string
          id?: string
          inventory_item_id?: string
          notes?: string | null
          original_sale_id?: string | null
          payment_method?: string
          product_name?: string
          quantity?: number
          sale_category?: string
          seller_id?: string | null
          total_cents?: number | null
          transaction_type?: string
          unit_price_cents?: number
          workplace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sales_transactions_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_transactions_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_transactions_original_sale_id_fkey"
            columns: ["original_sale_id"]
            isOneToOne: false
            referencedRelation: "sales_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_transactions_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_transactions_workplace_id_fkey"
            columns: ["workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
        ]
      }
      shifts: {
        Row: {
          confirmation_revision: string | null
          confirmed_at: string | null
          created_at: string
          end_time: string
          event_id: string
          id: string
          marketplace_note: string | null
          marketplace_open: boolean
          marketplace_opened_at: string | null
          marketplace_opened_by: string | null
          notes: string | null
          overlap_allowed: boolean
          responded_at: string | null
          response_reason: string | null
          response_status: string
          responsible_lead_id: string | null
          role: string | null
          role_name: string
          scheduled_end: string
          scheduled_start: string
          shift_kind: string
          start_time: string
          status: string
          updated_at: string
          user_id: string
          workplace_id: string
        }
        Insert: {
          confirmation_revision?: string | null
          confirmed_at?: string | null
          created_at?: string
          end_time: string
          event_id: string
          id?: string
          marketplace_note?: string | null
          marketplace_open?: boolean
          marketplace_opened_at?: string | null
          marketplace_opened_by?: string | null
          notes?: string | null
          overlap_allowed?: boolean
          responded_at?: string | null
          response_reason?: string | null
          response_status?: string
          responsible_lead_id?: string | null
          role?: string | null
          role_name?: string
          scheduled_end: string
          scheduled_start: string
          shift_kind?: string
          start_time: string
          status?: string
          updated_at?: string
          user_id: string
          workplace_id: string
        }
        Update: {
          confirmation_revision?: string | null
          confirmed_at?: string | null
          created_at?: string
          end_time?: string
          event_id?: string
          id?: string
          marketplace_note?: string | null
          marketplace_open?: boolean
          marketplace_opened_at?: string | null
          marketplace_opened_by?: string | null
          notes?: string | null
          overlap_allowed?: boolean
          responded_at?: string | null
          response_reason?: string | null
          response_status?: string
          responsible_lead_id?: string | null
          role?: string | null
          role_name?: string
          scheduled_end?: string
          scheduled_start?: string
          shift_kind?: string
          start_time?: string
          status?: string
          updated_at?: string
          user_id?: string
          workplace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shifts_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_marketplace_opened_by_fkey"
            columns: ["marketplace_opened_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_responsible_lead_id_fkey"
            columns: ["responsible_lead_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_workplace_id_fkey"
            columns: ["workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_pay_rates: {
        Row: {
          created_at: string
          created_by: string
          currency: string
          effective_from: string
          effective_until: string | null
          employer_cost_multiplier_bps: number
          hourly_rate_cents: number
          id: string
          notes: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          created_by: string
          currency?: string
          effective_from?: string
          effective_until?: string | null
          employer_cost_multiplier_bps?: number
          hourly_rate_cents: number
          id?: string
          notes?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string
          currency?: string
          effective_from?: string
          effective_until?: string | null
          employer_cost_multiplier_bps?: number
          hourly_rate_cents?: number
          id?: string
          notes?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_pay_rates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_pay_rates_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      task_assignments: {
        Row: {
          assigned_by: string | null
          confirmed_at: string | null
          created_at: string
          id: string
          portal_scope: string | null
          status: string
          task_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          assigned_by?: string | null
          confirmed_at?: string | null
          created_at?: string
          id?: string
          portal_scope?: string | null
          status?: string
          task_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          assigned_by?: string | null
          confirmed_at?: string | null
          created_at?: string
          id?: string
          portal_scope?: string | null
          status?: string
          task_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_assignments_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_assignments_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_assignments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          assigned_user_id: string | null
          completed_at: string | null
          completed_by: string | null
          created_at: string
          created_by: string | null
          description: string | null
          event_id: string | null
          id: string
          promotion_only: boolean
          status: string
          title: string
          updated_at: string
          workplace_id: string | null
        }
        Insert: {
          assigned_user_id?: string | null
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          event_id?: string | null
          id?: string
          promotion_only?: boolean
          status?: string
          title: string
          updated_at?: string
          workplace_id?: string | null
        }
        Update: {
          assigned_user_id?: string | null
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          event_id?: string | null
          id?: string
          promotion_only?: boolean
          status?: string
          title?: string
          updated_at?: string
          workplace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tasks_assigned_user_id_fkey"
            columns: ["assigned_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_completed_by_fkey"
            columns: ["completed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_workplace_id_fkey"
            columns: ["workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
        ]
      }
      time_corrections: {
        Row: {
          break_session_id: string | null
          corrected_at: string
          corrected_by: string
          corrected_value: string
          field_name: string
          id: string
          original_value: string
          reason: string
          user_id: string
          work_session_id: string | null
        }
        Insert: {
          break_session_id?: string | null
          corrected_at?: string
          corrected_by: string
          corrected_value: string
          field_name: string
          id?: string
          original_value: string
          reason: string
          user_id: string
          work_session_id?: string | null
        }
        Update: {
          break_session_id?: string | null
          corrected_at?: string
          corrected_by?: string
          corrected_value?: string
          field_name?: string
          id?: string
          original_value?: string
          reason?: string
          user_id?: string
          work_session_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "time_corrections_break_session_id_fkey"
            columns: ["break_session_id"]
            isOneToOne: false
            referencedRelation: "break_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_corrections_corrected_by_fkey"
            columns: ["corrected_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_corrections_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_corrections_work_session_id_fkey"
            columns: ["work_session_id"]
            isOneToOne: false
            referencedRelation: "work_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      time_review_requests: {
        Row: {
          adjusted_start: string | null
          check_in_id: string
          created_at: string
          id: string
          reason: string
          requested_start: string
          reviewed_at: string | null
          reviewed_by: string | null
          scheduled_start: string
          shift_id: string
          status: string
          user_id: string
          work_session_id: string
        }
        Insert: {
          adjusted_start?: string | null
          check_in_id: string
          created_at?: string
          id?: string
          reason: string
          requested_start: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          scheduled_start: string
          shift_id: string
          status?: string
          user_id: string
          work_session_id: string
        }
        Update: {
          adjusted_start?: string | null
          check_in_id?: string
          created_at?: string
          id?: string
          reason?: string
          requested_start?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          scheduled_start?: string
          shift_id?: string
          status?: string
          user_id?: string
          work_session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "time_review_requests_check_in_id_fkey"
            columns: ["check_in_id"]
            isOneToOne: true
            referencedRelation: "check_ins"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_review_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_review_requests_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_review_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_review_requests_work_session_id_fkey"
            columns: ["work_session_id"]
            isOneToOne: false
            referencedRelation: "work_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      timesheets: {
        Row: {
          created_at: string
          event_id: string
          id: string
          locked_at: string | null
          rejection_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          submitted_at: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          event_id: string
          id?: string
          locked_at?: string | null
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_at?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          event_id?: string
          id?: string
          locked_at?: string | null
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "timesheets_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timesheets_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timesheets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      training_progress: {
        Row: {
          participant_id: string
          results: Json
          role: string
          scenario_id: string
          updated_at: string
        }
        Insert: {
          participant_id: string
          results?: Json
          role: string
          scenario_id: string
          updated_at?: string
        }
        Update: {
          participant_id?: string
          results?: Json
          role?: string
          scenario_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "training_progress_scenario_id_fkey"
            columns: ["scenario_id"]
            isOneToOne: false
            referencedRelation: "training_scenarios"
            referencedColumns: ["id"]
          },
        ]
      }
      training_questions: {
        Row: {
          answer: string | null
          answered_at: string | null
          created_at: string
          id: string
          participant_id: string
          question: string
          role: string
          scenario_id: string
          status: string
        }
        Insert: {
          answer?: string | null
          answered_at?: string | null
          created_at?: string
          id?: string
          participant_id: string
          question: string
          role: string
          scenario_id: string
          status?: string
        }
        Update: {
          answer?: string | null
          answered_at?: string | null
          created_at?: string
          id?: string
          participant_id?: string
          question?: string
          role?: string
          scenario_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "training_questions_scenario_id_fkey"
            columns: ["scenario_id"]
            isOneToOne: false
            referencedRelation: "training_scenarios"
            referencedColumns: ["id"]
          },
        ]
      }
      training_scenario_members: {
        Row: {
          created_at: string
          scenario_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          scenario_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          scenario_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "training_scenario_members_scenario_id_fkey"
            columns: ["scenario_id"]
            isOneToOne: false
            referencedRelation: "training_scenarios"
            referencedColumns: ["id"]
          },
        ]
      }
      training_scenarios: {
        Row: {
          id: string
          name: string
          owner_id: string
          payload: Json
          updated_at: string
        }
        Insert: {
          id?: string
          name?: string
          owner_id: string
          payload?: Json
          updated_at?: string
        }
        Update: {
          id?: string
          name?: string
          owner_id?: string
          payload?: Json
          updated_at?: string
        }
        Relationships: []
      }
      upload_security_scans: {
        Row: {
          attempts: number
          bucket_id: string
          created_at: string
          engine: string | null
          engine_result: Json
          file_size_bytes: number | null
          id: string
          mime_type: string
          risk_class: string
          scanned_at: string | null
          sha256: string | null
          status: string
          storage_path: string
          updated_at: string
          uploaded_by: string | null
        }
        Insert: {
          attempts?: number
          bucket_id: string
          created_at?: string
          engine?: string | null
          engine_result?: Json
          file_size_bytes?: number | null
          id?: string
          mime_type: string
          risk_class: string
          scanned_at?: string | null
          sha256?: string | null
          status?: string
          storage_path: string
          updated_at?: string
          uploaded_by?: string | null
        }
        Update: {
          attempts?: number
          bucket_id?: string
          created_at?: string
          engine?: string | null
          engine_result?: Json
          file_size_bytes?: number | null
          id?: string
          mime_type?: string
          risk_class?: string
          scanned_at?: string | null
          sha256?: string | null
          status?: string
          storage_path?: string
          updated_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "upload_security_scans_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      upt_audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          entity_id: string | null
          entity_type: string
          id: string
          metadata: Json
        }
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type: string
          id?: string
          metadata?: Json
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string
          id?: string
          metadata?: Json
        }
        Relationships: [
          {
            foreignKeyName: "upt_audit_logs_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      upt_organization_leadership: {
        Row: {
          assigned_at: string
          assigned_by: string
          managed_portal_grant: boolean
          slot: string
          user_id: string
        }
        Insert: {
          assigned_at?: string
          assigned_by: string
          managed_portal_grant?: boolean
          slot: string
          user_id: string
        }
        Update: {
          assigned_at?: string
          assigned_by?: string
          managed_portal_grant?: boolean
          slot?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "upt_organization_leadership_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "upt_organization_leadership_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      upt_personnel_role_slots: {
        Row: {
          role_one: string
          role_two: string | null
          updated_at: string
          updated_by: string
          user_id: string
        }
        Insert: {
          role_one: string
          role_two?: string | null
          updated_at?: string
          updated_by: string
          user_id: string
        }
        Update: {
          role_one?: string
          role_two?: string | null
          updated_at?: string
          updated_by?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "upt_personnel_role_slots_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "upt_personnel_role_slots_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_error_reports: {
        Row: {
          ai_category: string | null
          ai_severity: string | null
          ai_summary: string | null
          ai_user_message: string | null
          auto_action: string
          client_context: Json
          created_at: string
          error_message: string
          error_name: string | null
          fingerprint: string
          god_prompt: string | null
          id: string
          last_reported_at: string
          maker_action: string | null
          maker_action_required: boolean
          maker_notified_at: string | null
          processing_attempts: number
          reported_count: number
          resolution_note: string | null
          resolved_at: string | null
          route: string
          source: string
          stack_trace: string | null
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          ai_category?: string | null
          ai_severity?: string | null
          ai_summary?: string | null
          ai_user_message?: string | null
          auto_action?: string
          client_context?: Json
          created_at?: string
          error_message: string
          error_name?: string | null
          fingerprint: string
          god_prompt?: string | null
          id?: string
          last_reported_at?: string
          maker_action?: string | null
          maker_action_required?: boolean
          maker_notified_at?: string | null
          processing_attempts?: number
          reported_count?: number
          resolution_note?: string | null
          resolved_at?: string | null
          route: string
          source?: string
          stack_trace?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          ai_category?: string | null
          ai_severity?: string | null
          ai_summary?: string | null
          ai_user_message?: string | null
          auto_action?: string
          client_context?: Json
          created_at?: string
          error_message?: string
          error_name?: string | null
          fingerprint?: string
          god_prompt?: string | null
          id?: string
          last_reported_at?: string
          maker_action?: string | null
          maker_action_required?: boolean
          maker_notified_at?: string | null
          processing_attempts?: number
          reported_count?: number
          resolution_note?: string | null
          resolved_at?: string | null
          route?: string
          source?: string
          stack_trace?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_error_reports_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      work_attachments: {
        Row: {
          briefing_id: string | null
          created_at: string
          id: string
          mime_type: string
          personal_instruction_id: string | null
          storage_path: string
          task_id: string | null
          uploaded_by: string
        }
        Insert: {
          briefing_id?: string | null
          created_at?: string
          id?: string
          mime_type: string
          personal_instruction_id?: string | null
          storage_path: string
          task_id?: string | null
          uploaded_by: string
        }
        Update: {
          briefing_id?: string | null
          created_at?: string
          id?: string
          mime_type?: string
          personal_instruction_id?: string | null
          storage_path?: string
          task_id?: string | null
          uploaded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_attachments_briefing_id_fkey"
            columns: ["briefing_id"]
            isOneToOne: false
            referencedRelation: "briefings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_attachments_personal_instruction_id_fkey"
            columns: ["personal_instruction_id"]
            isOneToOne: false
            referencedRelation: "personal_instructions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_attachments_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_attachments_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      work_sessions: {
        Row: {
          break_allowance_minutes: number
          created_at: string
          end_time: string | null
          ended_at: string | null
          event_id: string
          id: string
          shift_id: string | null
          start_gps_evidence: Json | null
          start_gps_status: string
          start_time: string
          started_at: string
          status: string
          stop_gps_evidence: Json | null
          stop_gps_status: string
          user_id: string
        }
        Insert: {
          break_allowance_minutes?: number
          created_at?: string
          end_time?: string | null
          ended_at?: string | null
          event_id: string
          id?: string
          shift_id?: string | null
          start_gps_evidence?: Json | null
          start_gps_status?: string
          start_time: string
          started_at?: string
          status?: string
          stop_gps_evidence?: Json | null
          stop_gps_status?: string
          user_id: string
        }
        Update: {
          break_allowance_minutes?: number
          created_at?: string
          end_time?: string | null
          ended_at?: string | null
          event_id?: string
          id?: string
          shift_id?: string | null
          start_gps_evidence?: Json | null
          start_gps_status?: string
          start_time?: string
          started_at?: string
          status?: string
          stop_gps_evidence?: Json | null
          stop_gps_status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_sessions_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_sessions_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      workplace_catalog: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          is_active: boolean
          maximum_staff: number | null
          minimum_staff: number
          name: string
          sort_order: number
          target_staff: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          maximum_staff?: number | null
          minimum_staff?: number
          name: string
          sort_order?: number
          target_staff?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          maximum_staff?: number | null
          minimum_staff?: number
          name?: string
          sort_order?: number
          target_staff?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "workplace_catalog_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      workplace_catalog_items: {
        Row: {
          catalog_workplace_id: string
          category: string | null
          created_at: string
          created_by: string | null
          default_quantity: number
          id: string
          is_active: boolean
          name: string
          updated_at: string
        }
        Insert: {
          catalog_workplace_id: string
          category?: string | null
          created_at?: string
          created_by?: string | null
          default_quantity?: number
          id?: string
          is_active?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          catalog_workplace_id?: string
          category?: string | null
          created_at?: string
          created_by?: string | null
          default_quantity?: number
          id?: string
          is_active?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "workplace_catalog_items_catalog_workplace_id_fkey"
            columns: ["catalog_workplace_id"]
            isOneToOne: false
            referencedRelation: "workplace_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workplace_catalog_items_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      workplace_inventory_notes: {
        Row: {
          body: string
          category: string | null
          created_at: string
          created_by: string
          event_id: string
          id: string
          is_active: boolean
          title: string
          updated_at: string
          workplace_id: string
        }
        Insert: {
          body: string
          category?: string | null
          created_at?: string
          created_by: string
          event_id: string
          id?: string
          is_active?: boolean
          title: string
          updated_at?: string
          workplace_id: string
        }
        Update: {
          body?: string
          category?: string | null
          created_at?: string
          created_by?: string
          event_id?: string
          id?: string
          is_active?: boolean
          title?: string
          updated_at?: string
          workplace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workplace_inventory_notes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workplace_inventory_notes_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workplace_inventory_notes_workplace_id_fkey"
            columns: ["workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workplace_transitions: {
        Row: {
          confirmed_at: string
          from_workplace_id: string | null
          id: string
          to_workplace_id: string
          transitioned_at: string
          user_id: string
          work_session_id: string
        }
        Insert: {
          confirmed_at?: string
          from_workplace_id?: string | null
          id?: string
          to_workplace_id: string
          transitioned_at?: string
          user_id: string
          work_session_id: string
        }
        Update: {
          confirmed_at?: string
          from_workplace_id?: string | null
          id?: string
          to_workplace_id?: string
          transitioned_at?: string
          user_id?: string
          work_session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workplace_transitions_from_workplace_id_fkey"
            columns: ["from_workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workplace_transitions_to_workplace_id_fkey"
            columns: ["to_workplace_id"]
            isOneToOne: false
            referencedRelation: "workplaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workplace_transitions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workplace_transitions_work_session_id_fkey"
            columns: ["work_session_id"]
            isOneToOne: false
            referencedRelation: "work_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      workplaces: {
        Row: {
          catalog_workplace_id: string | null
          created_at: string
          default_shift_end: string | null
          default_shift_start: string | null
          description: string | null
          event_id: string
          id: string
          is_active: boolean
          map_label: string | null
          map_x: number | null
          map_y: number | null
          maximum_staff: number | null
          minimum_staff: number
          name: string
          sort_order: number
          target_staff: number
        }
        Insert: {
          catalog_workplace_id?: string | null
          created_at?: string
          default_shift_end?: string | null
          default_shift_start?: string | null
          description?: string | null
          event_id: string
          id?: string
          is_active?: boolean
          map_label?: string | null
          map_x?: number | null
          map_y?: number | null
          maximum_staff?: number | null
          minimum_staff?: number
          name: string
          sort_order?: number
          target_staff?: number
        }
        Update: {
          catalog_workplace_id?: string | null
          created_at?: string
          default_shift_end?: string | null
          default_shift_start?: string | null
          description?: string | null
          event_id?: string
          id?: string
          is_active?: boolean
          map_label?: string | null
          map_x?: number | null
          map_y?: number | null
          maximum_staff?: number | null
          minimum_staff?: number
          name?: string
          sort_order?: number
          target_staff?: number
        }
        Relationships: [
          {
            foreignKeyName: "workplaces_catalog_workplace_id_fkey"
            columns: ["catalog_workplace_id"]
            isOneToOne: false
            referencedRelation: "workplace_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workplaces_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      admin_financial_payment_balances: {
        Row: {
          document_id: string | null
          gross_amount: number | null
          outstanding_amount: number | null
          paid_amount: number | null
        }
        Relationships: []
      }
    }
    Functions: {
      upt_accept_shift_handover: {
        Args: { p_handover: string }
        Returns: undefined
      }
      upt_acknowledge_briefing: {
        Args: { p_briefing: string }
        Returns: undefined
      }
      upt_acknowledge_incident: {
        Args: { p_incident: string }
        Returns: undefined
      }
      upt_acknowledge_personal_instruction: {
        Args: { p_instruction: string }
        Returns: string
      }
      upt_add_operational_checklist_item: {
        Args: {
          p_checklist: string
          p_label: string
          p_required?: boolean
          p_requires_photo?: boolean
        }
        Returns: string
      }
      upt_admin_assign_event_promotion_task: {
        Args: { p_task: string; p_user: string }
        Returns: string
      }
      upt_admin_assign_promotion_task: {
        Args: { p_task: string; p_user: string }
        Returns: string
      }
      upt_admin_classify_event_task_assignment: {
        Args: { p_assignment: string; p_scope: string }
        Returns: string
      }
      upt_admin_correct_time: {
        Args: {
          p_corrected_value: string
          p_field_name: string
          p_reason: string
          p_target_id: string
          p_target_type: string
        }
        Returns: string
      }
      upt_admin_create_promotion_task: {
        Args: {
          p_description: string
          p_request: string
          p_title: string
          p_users: string[]
        }
        Returns: string
      }
      upt_admin_event_lifecycle_get: {
        Args: { p_event: string }
        Returns: Json
      }
      upt_admin_event_lifecycle_set: {
        Args: { p_event: string; p_state: string; p_step: string }
        Returns: Json
      }
      upt_admin_ignore_bank_statement: {
        Args: { p_reason: string; p_statement: string }
        Returns: Json
      }
      upt_admin_import_bank_statement_transactions: {
        Args: { p_rows: Json }
        Returns: Json
      }
      upt_admin_import_invoice_lines_csv: {
        Args: {
          p_document: string
          p_request: string
          p_rows: Json
          p_sha256: string
          p_source_name: string
        }
        Returns: Json
      }
      upt_admin_link_existing_bank_statement_payment: {
        Args: { p_payment: string; p_statement: string }
        Returns: Json
      }
      upt_admin_login_failure: {
        Args: {
          p_ip?: string
          p_location?: string
          p_login: string
          p_user_agent?: string
        }
        Returns: Json
      }
      upt_admin_login_guard: { Args: { p_login: string }; Returns: Json }
      upt_admin_login_success: {
        Args: {
          p_ip?: string
          p_location?: string
          p_login: string
          p_user_agent?: string
        }
        Returns: undefined
      }
      upt_admin_operational_profiles: {
        Args: never
        Returns: {
          full_name: string
          id: string
          phone_number: string
          role: string
        }[]
      }
      upt_admin_paper_token_tariff_eco_save: {
        Args: {
          p_cup_cents: number
          p_event: string
          p_half: boolean
          p_minimum: number
          p_revision: number
          p_strip: number
          p_tiles: number[]
          p_voucher: number
        }
        Returns: Json
      }
      upt_admin_paper_token_tariff_get: {
        Args: { p_event: string }
        Returns: Json
      }
      upt_admin_paper_token_tariff_save: {
        Args: {
          p_event: string
          p_half: boolean
          p_minimum: number
          p_revision: number
          p_strip: number
          p_tiles: number[]
          p_voucher: number
        }
        Returns: Json
      }
      upt_admin_pending_profiles: {
        Args: never
        Returns: {
          full_name: string
          id: string
          updated_at: string
        }[]
      }
      upt_admin_personnel_details: {
        Args: never
        Returns: {
          approved: boolean
          date_of_birth: string
          email: string
          full_name: string
          home_address: string
          iban: string
          id: string
          national_register_number: string
          phone_number: string
          profile_photo_url: string
          role: string
          updated_at: string
        }[]
      }
      upt_admin_personnel_details_v2: {
        Args: never
        Returns: {
          account_blocked: boolean
          approved: boolean
          blocked_at: string
          blocked_reason: string
          date_of_birth: string
          email: string
          full_name: string
          home_address: string
          iban: string
          id: string
          national_register_number: string
          phone_number: string
          profile_photo_url: string
          role: string
          updated_at: string
        }[]
      }
      upt_admin_post_bank_statement_payment: {
        Args: { p_document: string; p_statement: string }
        Returns: Json
      }
      upt_admin_profiles: {
        Args: never
        Returns: {
          account_blocked: boolean
          app_profile_completed_at: string | null
          app_profile_required: boolean
          approved: boolean
          approved_before_block: boolean | null
          blocked_at: string | null
          blocked_by: string | null
          blocked_reason: string | null
          date_of_birth: string | null
          full_name: string | null
          home_address: string | null
          iban: string | null
          id: string
          national_register_number: string | null
          phone_number: string | null
          preferred_workplace_id: string | null
          profile_photo_url: string | null
          role: string
          updated_at: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      upt_admin_promotion_discipline_list: {
        Args: never
        Returns: {
          blocked_until: string
          permanently_blocked: boolean
          strikes: number
          suspension_count: number
          user_id: string
        }[]
      }
      upt_admin_promotion_task_members: {
        Args: never
        Returns: {
          full_name: string
          user_id: string
        }[]
      }
      upt_admin_receive_inventory_batch: {
        Args: { p_document: string; p_request: string; p_rows: Json }
        Returns: number
      }
      upt_admin_record_promotion_violation: {
        Args: {
          p_assignment: string
          p_details: string
          p_reason: string
          p_user: string
        }
        Returns: number
      }
      upt_admin_register_promotion_reference: {
        Args: { p_path: string; p_sha256: string; p_task: string }
        Returns: string
      }
      upt_admin_release_readiness_snapshot: {
        Args: never
        Returns: {
          active_breaks: number
          active_sessions: number
          checked_at: string
          latest_migration_version: string
          offline_failed: number
          offline_pending: number
          offline_stale: number
          open_incidents: number
          pending_checkins: number
          pending_checkouts: number
        }[]
      }
      upt_admin_review_early_start: {
        Args: { p_review: string; p_start?: string }
        Returns: string
      }
      upt_admin_review_promotion_evidence: {
        Args: { p_details: string; p_evidence: string; p_status: string }
        Returns: undefined
      }
      upt_admin_roster_apply: { Args: { p_id: string }; Returns: undefined }
      upt_admin_roster_create: {
        Args: {
          p_details: string
          p_end: string
          p_event: string
          p_start: string
          p_title: string
        }
        Returns: string
      }
      upt_admin_roster_plan_new: {
        Args: {
          p_id: string
          p_overlap_allowed?: boolean
          p_role_name: string
          p_shift_kind?: string
          p_user: string
          p_workplace: string
        }
        Returns: undefined
      }
      upt_admin_roster_review: {
        Args: { p_approve: boolean; p_id: string; p_note?: string }
        Returns: undefined
      }
      upt_admin_roster_shift_options: {
        Args: never
        Returns: {
          event_id: string
          id: string
          scheduled_end: string
          scheduled_start: string
        }[]
      }
      upt_admin_roster_staff_options: {
        Args: never
        Returns: {
          event_id: string
          full_name: string
          user_id: string
        }[]
      }
      upt_admin_roster_submit: { Args: { p_id: string }; Returns: undefined }
      upt_admin_roster_target: {
        Args: { p_id: string; p_shift: string }
        Returns: undefined
      }
      upt_admin_roster_workplace_options: {
        Args: never
        Returns: {
          event_id: string
          name: string
          workplace_id: string
        }[]
      }
      upt_admin_set_account: {
        Args: { p_approved: boolean; p_role: string; p_user: string }
        Returns: undefined
      }
      upt_admin_set_personnel_block: {
        Args: { p_blocked: boolean; p_reason?: string; p_user: string }
        Returns: undefined
      }
      upt_admin_set_personnel_roles_if_current: {
        Args: {
          p_confirm_head: boolean
          p_expected_updated_at: string
          p_role_one: string
          p_role_two: string
          p_save_slot: number
          p_user: string
        }
        Returns: Json
      }
      upt_admin_set_portal_role: {
        Args: {
          p_action: string
          p_portal: string
          p_role: string
          p_user_id: string
        }
        Returns: string
      }
      upt_admin_set_responsible_assignment: {
        Args: { p_assign: boolean; p_user: string; p_workplace: string }
        Returns: undefined
      }
      upt_admin_set_two_personnel_roles: {
        Args: {
          p_confirm_head?: boolean
          p_role_one: string
          p_role_two: string
          p_user: string
        }
        Returns: Json
      }
      upt_admin_settle_provider_bank_statement: {
        Args: {
          p_fee_cents: number
          p_note: string
          p_statement: string
          p_transactions: string[]
        }
        Returns: Json
      }
      upt_admin_system_health: {
        Args: never
        Returns: {
          active_breaks: number
          active_sessions: number
          approved_users: number
          checked_at: string
          enabled_push_subscriptions: number
          notifications_24h: number
          offline_failed: number
          offline_operations_24h: number
          offline_pending: number
          offline_stale: number
          offline_synced_24h: number
          open_incidents: number
          pending_checkins: number
          pending_checkouts: number
          recent_audit_24h: number
          unread_notifications: number
        }[]
      }
      upt_admin_unblock_promotion: {
        Args: { p_reason: string; p_user: string }
        Returns: undefined
      }
      upt_admin_update_event_task: {
        Args: { p_description: string; p_task: string; p_title: string }
        Returns: string
      }
      upt_admin_update_promotion_task: {
        Args: {
          p_description: string
          p_expected_updated_at: string
          p_task: string
          p_title: string
        }
        Returns: string
      }
      upt_administration_document_balances: {
        Args: { p_ids: string[] }
        Returns: Json
      }
      upt_administration_finance_summary: { Args: never; Returns: Json }
      upt_administration_inventory_discrepancy_summary: {
        Args: { p_event?: string }
        Returns: Json
      }
      upt_administration_payroll_export_readiness: {
        Args: { p_event: string }
        Returns: Json
      }
      upt_administration_payroll_rows: {
        Args: { p_event: string }
        Returns: Json
      }
      upt_administration_save_event_draft: {
        Args: {
          p_end_at: string
          p_event_id: string
          p_name: string
          p_start_at: string
          p_venue?: string
        }
        Returns: string
      }
      upt_administration_save_located_event_draft: {
        Args: {
          p_address: string
          p_end_at: string
          p_event_id: string
          p_latitude: number
          p_longitude: number
          p_name: string
          p_start_at: string
          p_venue: string
        }
        Returns: string
      }
      upt_administration_timesheet_labels: {
        Args: { p_timesheet_ids: string[] }
        Returns: {
          crew_name: string
          event_id: string
          event_name: string
          timesheet_id: string
          user_id: string
        }[]
      }
      upt_apply_event_template: {
        Args: {
          p_address?: string
          p_end: string
          p_name: string
          p_start: string
          p_template: string
          p_venue?: string
        }
        Returns: string
      }
      upt_apply_event_template_v2: {
        Args: {
          p_address?: string
          p_end: string
          p_name: string
          p_start: string
          p_template: string
          p_venue?: string
        }
        Returns: string
      }
      upt_apply_operational_checklist_template: {
        Args: { p_event: string; p_template: string; p_workplace: string }
        Returns: string
      }
      upt_apply_planning_recommendation: {
        Args: { p_recommendation: string }
        Returns: string
      }
      upt_archive_event: { Args: { p_event: string }; Returns: undefined }
      upt_archive_event_document: {
        Args: { p_document: string }
        Returns: string
      }
      upt_archive_workplace_inventory_note: {
        Args: { p_note: string }
        Returns: undefined
      }
      upt_artist_hospitality_add: {
        Args: {
          p_entry: string
          p_item: string
          p_notes?: string
          p_quantity?: number
        }
        Returns: string
      }
      upt_artist_hospitality_remove: {
        Args: { p_item: string }
        Returns: undefined
      }
      upt_artist_hospitality_toggle: {
        Args: { p_done: boolean; p_item: string }
        Returns: undefined
      }
      upt_assign_available_crew_shift: {
        Args: {
          p_end: string
          p_event: string
          p_overlap_allowed?: boolean
          p_role_name: string
          p_shift_kind?: string
          p_start: string
          p_user: string
          p_workplace: string
        }
        Returns: string
      }
      upt_assign_task: {
        Args: { p_task: string; p_user: string }
        Returns: string
      }
      upt_attach_incident_photo: {
        Args: { p_incident: string; p_operation: string; p_photo_path: string }
        Returns: string
      }
      upt_audit_export: { Args: never; Returns: undefined }
      upt_backstage_artist_checklist_update: {
        Args: {
          p_artist_received: boolean
          p_drinks_ready: boolean
          p_entry: string
        }
        Returns: undefined
      }
      upt_can_access_workplace: {
        Args: { p_event: string; p_workplace: string }
        Returns: boolean
      }
      upt_can_manage_administration: { Args: never; Returns: boolean }
      upt_can_manage_integrations: { Args: never; Returns: boolean }
      upt_can_manage_task: {
        Args: { p_task: string; p_uid?: string }
        Returns: boolean
      }
      upt_can_read_channel: { Args: { p_channel: string }; Returns: boolean }
      upt_can_read_profile_photo: { Args: { p_path: string }; Returns: boolean }
      upt_can_read_task: {
        Args: { p_task: string; p_uid?: string }
        Returns: boolean
      }
      upt_cancel_artist_signature_preparation: {
        Args: { p_request_id: string }
        Returns: boolean
      }
      upt_cancel_inventory_settlement: {
        Args: { p_request: string }
        Returns: undefined
      }
      upt_cancel_shift: {
        Args: { p_reason?: string; p_shift: string }
        Returns: undefined
      }
      upt_cancel_shift_change: {
        Args: { p_request: string }
        Returns: undefined
      }
      upt_capture_event_template: {
        Args: { p_event: string; p_name: string; p_sections?: string[] }
        Returns: string
      }
      upt_chat_channel_people: {
        Args: { p_channel: string }
        Returns: {
          full_name: string
          id: string
          profile_photo_url: string
        }[]
      }
      upt_chat_channel_summaries: {
        Args: never
        Returns: {
          can_pin: boolean
          channel_id: string
          last_read_at: string
          mention_count: number
          mute_mode: string
          peer_last_read_at: string
          pinned_count: number
          unread_count: number
        }[]
      }
      upt_chat_message_readers: {
        Args: { p_message: string }
        Returns: {
          full_name: string
          profile_photo_url: string
          read_at: string
          user_id: string
        }[]
      }
      upt_chat_pins: {
        Args: { p_channel: string }
        Returns: {
          body: string
          message_created_at: string
          message_id: string
          pinned_at: string
          pinned_by: string
          sender_id: string
        }[]
      }
      upt_chat_signal_authorized: {
        Args: { p_topic: string }
        Returns: boolean
      }
      upt_chat_typing_users: {
        Args: { p_channel: string }
        Returns: {
          full_name: string
          user_id: string
        }[]
      }
      upt_chat_unread_total: { Args: never; Returns: number }
      upt_claim_error_report_ai: { Args: { p_report: string }; Returns: string }
      upt_claim_marketplace_shift: {
        Args: { p_reason: string; p_shift: string }
        Returns: string
      }
      upt_claimable_shifts: {
        Args: never
        Returns: {
          event_id: string
          event_name: string
          role_name: string
          scheduled_end: string
          scheduled_start: string
          shift_id: string
          shift_kind: string
          workplace_id: string
          workplace_name: string
        }[]
      }
      upt_close_event: {
        Args: { p_event: string; p_force?: boolean; p_reason?: string }
        Returns: undefined
      }
      upt_close_operational_checklist: {
        Args: { p_checklist: string }
        Returns: undefined
      }
      upt_command_center: { Args: { p_event: string }; Returns: Json }
      upt_complete_event_onboarding_step: {
        Args: { p_event: string; p_step: string }
        Returns: undefined
      }
      upt_confirm_shift: { Args: { p_shift: string }; Returns: undefined }
      upt_confirm_task_assignment: {
        Args: { p_assignment: string }
        Returns: string
      }
      upt_confirm_workplace_transition: {
        Args: { p_to_workplace: string; p_work_session: string }
        Returns: string
      }
      upt_create_assigned_task: {
        Args: {
          p_description: string
          p_event: string
          p_title: string
          p_user: string
          p_workplace: string
        }
        Returns: string
      }
      upt_create_event_document: {
        Args: {
          p_audience: string
          p_description: string
          p_event: string
          p_file_name: string
          p_file_size_bytes: number
          p_kind: string
          p_mime_type: string
          p_offline_critical?: boolean
          p_storage_path: string
          p_title: string
          p_workplace: string
        }
        Returns: string
      }
      upt_create_incident: {
        Args: {
          p_accuracy_m?: number
          p_event: string
          p_latitude?: number
          p_longitude?: number
          p_message: string
          p_photo_path?: string
          p_workplace: string
        }
        Returns: string
      }
      upt_create_inventory_item:
        | {
            Args: {
              p_category?: string
              p_name: string
              p_quantity?: number
              p_workplace: string
            }
            Returns: string
          }
        | {
            Args: {
              p_category?: string
              p_item_kind?: string
              p_name: string
              p_quantity?: number
              p_workplace: string
            }
            Returns: string
          }
      upt_create_operational_checklist: {
        Args: {
          p_description?: string
          p_event: string
          p_kind: string
          p_title: string
          p_workplace: string
        }
        Returns: string
      }
      upt_create_private_chat: { Args: { p_user: string }; Returns: string }
      upt_create_qr_resource: {
        Args: {
          p_event: string
          p_resource_id: string
          p_resource_type: string
          p_route: string
          p_title: string
          p_workplace: string
        }
        Returns: string
      }
      upt_create_shift: {
        Args: {
          p_end: string
          p_overlap_allowed?: boolean
          p_role_name: string
          p_shift_kind?: string
          p_start: string
          p_user: string
          p_workplace: string
        }
        Returns: string
      }
      upt_create_workplace_catalog: {
        Args: {
          p_description?: string
          p_maximum_staff?: number
          p_minimum_staff?: number
          p_name: string
          p_sort_order?: number
          p_target_staff?: number
        }
        Returns: string
      }
      upt_create_workplace_catalog_item: {
        Args: {
          p_category?: string
          p_name: string
          p_quantity?: number
          p_workplace: string
        }
        Returns: string
      }
      upt_create_workplace_inventory_note: {
        Args: {
          p_body: string
          p_category?: string
          p_title: string
          p_workplace: string
        }
        Returns: string
      }
      upt_crew_directory: {
        Args: never
        Returns: {
          full_name: string
          id: string
          phone_number: string
          profile_photo_url: string
        }[]
      }
      upt_current_effective_role: { Args: never; Returns: string }
      upt_current_is_owner: { Args: never; Returns: boolean }
      upt_current_profile: {
        Args: never
        Returns: {
          account_blocked: boolean
          approved: boolean
          full_name: string
          id: string
          phone_number: string
          profile_photo_url: string
          role: string
        }[]
      }
      upt_current_profile_completion: {
        Args: never
        Returns: {
          completed: boolean
          required: boolean
        }[]
      }
      upt_current_session_context: {
        Args: never
        Returns: {
          account_blocked: boolean
          approved: boolean
          effective_role: string
          full_name: string
          id: string
          is_owner: boolean
          phone_number: string
          profile_photo_url: string
          role: string
          verified_email: string
        }[]
      }
      upt_current_work_context: {
        Args: never
        Returns: {
          event_id: string
          event_name: string
          session_id: string
          shift_id: string
          started_at: string
          workplace_id: string
          workplace_name: string
        }[]
      }
      upt_decide_check_in: {
        Args: { p_approve: boolean; p_check_in: string; p_notes?: string }
        Returns: string
      }
      upt_decide_check_out: {
        Args: { p_approve: boolean; p_check_out: string; p_notes?: string }
        Returns: string
      }
      upt_decide_inventory_settlement: {
        Args: { p_decision: string; p_note?: string; p_request: string }
        Returns: undefined
      }
      upt_decide_marketplace_claim: {
        Args: { p_claim: string; p_decision: string; p_reason?: string }
        Returns: undefined
      }
      upt_decide_shift_change: {
        Args: { p_decision: string; p_reason?: string; p_request: string }
        Returns: undefined
      }
      upt_delete_private_chat: {
        Args: { p_channel: string }
        Returns: undefined
      }
      upt_dismiss_planning_recommendation: {
        Args: { p_recommendation: string }
        Returns: undefined
      }
      upt_driver_dashboard: {
        Args: { p_event: string }
        Returns: {
          address: string
          driver_name: string
          driving: boolean
          eta_at: string
          passenger_name: string
          started_at: string
          total_km: number
          trip_status: string
          user_id: string
        }[]
      }
      upt_driver_set_trip_status: {
        Args: { p_eta?: string; p_status: string; p_task: string }
        Returns: undefined
      }
      upt_driver_time_summary: {
        Args: { p_work_session: string }
        Returns: {
          driving_seconds: number
          event_seconds: number
          total_km: number
        }[]
      }
      upt_duplicate_event: {
        Args: {
          p_end: string
          p_event: string
          p_name: string
          p_start: string
        }
        Returns: string
      }
      upt_effective_role: { Args: { uid?: string }; Returns: string }
      upt_event_command_snapshot: { Args: { p_event: string }; Returns: Json }
      upt_event_onboarding_status: { Args: { p_event: string }; Returns: Json }
      upt_event_payroll_summary: {
        Args: { p_event: string }
        Returns: {
          break_minutes: number
          employer_cost_multiplier_bps: number
          estimate_only: boolean
          estimated_cost_cents: number
          full_name: string
          hourly_rate_cents: number
          net_minutes: number
          user_id: string
          worked_minutes: number
        }[]
      }
      upt_event_readiness_details: { Args: { p_event: string }; Returns: Json }
      upt_event_staff_capacity: {
        Args: { p_event_ids: string[] }
        Returns: { event_id: string; confirmed: number }[]
      }
      upt_feature_allowed: {
        Args: { p_event?: string; p_feature: string; p_workplace?: string }
        Returns: boolean
      }
      upt_feature_visible: {
        Args: { p_event?: string; p_feature: string; p_workplace?: string }
        Returns: boolean
      }
      upt_finalize_error_report_ai: {
        Args: {
          p_auto_action?: string
          p_category: string
          p_god_prompt?: string
          p_maker_action?: string
          p_maker_action_required?: boolean
          p_report: string
          p_severity: string
          p_status: string
          p_summary: string
          p_user_message: string
        }
        Returns: undefined
      }
      upt_finish_error_report_ai_attempt: {
        Args: {
          p_attempt: string
          p_auto_action?: string
          p_category: string
          p_god_prompt?: string
          p_maker_action?: string
          p_maker_action_required?: boolean
          p_report: string
          p_severity: string
          p_status: string
          p_summary: string
          p_user_message: string
        }
        Returns: boolean
      }
      upt_force_archive_event: {
        Args: { p_event: string; p_reason: string }
        Returns: undefined
      }
      upt_generate_event_report: { Args: { p_event: string }; Returns: Json }
      upt_generate_planning_recommendations: {
        Args: { p_event: string }
        Returns: number
      }
      upt_geoapify_rate_limit: { Args: never; Returns: Json }
      upt_god_data_audit_list: {
        Args: { p_limit?: number; p_token: string }
        Returns: Json
      }
      upt_god_data_catalog: { Args: { p_token: string }; Returns: Json }
      upt_god_data_mutate: {
        Args: {
          p_before: Json
          p_key: Json
          p_operation: string
          p_table: string
          p_token: string
          p_values: Json
        }
        Returns: Json
      }
      upt_god_data_rollback: {
        Args: { p_audit_id: number; p_token: string }
        Returns: Json
      }
      upt_god_data_rows: {
        Args: { p_offset?: number; p_table: string; p_token: string }
        Returns: Json
      }
      upt_god_database_connect: {
        Args: { p_secret: string; p_token: string }
        Returns: undefined
      }
      upt_god_database_disconnect: {
        Args: { p_token: string }
        Returns: undefined
      }
      upt_god_database_secret: { Args: { p_token: string }; Returns: string }
      upt_god_error_report_mark_working: {
        Args: { p_report: string; p_token: string }
        Returns: undefined
      }
      upt_god_error_report_resolve: {
        Args: { p_note?: string; p_report: string; p_token: string }
        Returns: undefined
      }
      upt_god_error_report_resolve_verified: {
        Args: {
          p_expected_last_reported_at: string
          p_expected_reported_count: number
          p_note: string
          p_report: string
          p_token: string
        }
        Returns: boolean
      }
      upt_god_error_reports: {
        Args: { p_limit?: number; p_token: string }
        Returns: Json
      }
      upt_god_is_configured: { Args: never; Returns: boolean }
      upt_god_login: {
        Args: { p_login: string; p_password: string }
        Returns: string
      }
      upt_god_login_owner: { Args: never; Returns: string }
      upt_god_logout: { Args: { p_token: string }; Returns: undefined }
      upt_god_maker_log_snapshot: {
        Args: { p_limit?: number; p_token: string }
        Returns: Json
      }
      upt_god_open_error_report: {
        Args: { p_report: string; p_token: string }
        Returns: Json
      }
      upt_god_repository_connect: {
        Args: { p_secret: string; p_token: string }
        Returns: undefined
      }
      upt_god_repository_disconnect: {
        Args: { p_token: string }
        Returns: undefined
      }
      upt_god_repository_secret: { Args: { p_token: string }; Returns: string }
      upt_god_role_rules: {
        Args: { p_role: string; p_token: string }
        Returns: {
          condition_key: string
          enabled: boolean
          feature_key: string
          group_key: string
          label: string
          role: string
          settings: Json
          sort_order: number
          visible: boolean
        }[]
      }
      upt_god_save_role_rules: {
        Args: { p_role: string; p_rules: Json; p_token: string }
        Returns: undefined
      }
      upt_god_session_valid: { Args: { p_token: string }; Returns: boolean }
      upt_god_set_credentials: {
        Args: { p_login: string; p_password: string }
        Returns: undefined
      }
      upt_god_sql_diagnostics: {
        Args: { p_check: string; p_token: string }
        Returns: Json
      }
      upt_god_upload_security_audit: {
        Args: { p_limit?: number; p_token: string }
        Returns: {
          attempts: number
          bucket_id: string
          created_at: string
          engine: string
          engine_result: Json
          file_size_bytes: number
          id: string
          mime_type: string
          risk_class: string
          scanned_at: string
          status: string
          storage_path: string
          updated_at: string
          uploaded_by: string
          uploader_email: string
          uploader_name: string
        }[]
      }
      upt_gps_assessment: {
        Args: {
          p_accuracy: number
          p_event: string
          p_failure?: string
          p_lat: number
          p_lon: number
        }
        Returns: Json
      }
      upt_guestlist_add_entry: {
        Args: {
          p_entry_type?: string
          p_event: string
          p_name: string
          p_notes?: string
          p_spots?: number
        }
        Returns: string
      }
      upt_guestlist_checkin: {
        Args: { p_delta: number; p_entry: string }
        Returns: Json
      }
      upt_guestlist_import: {
        Args: { p_entries: Json; p_event: string; p_source_document?: string }
        Returns: Json
      }
      upt_guestlist_remove_entry: {
        Args: { p_entry: string }
        Returns: undefined
      }
      upt_guestlist_set_artist_hospitality: {
        Args: { p_drinks?: string; p_entry: string; p_notes?: string }
        Returns: undefined
      }
      upt_guestlist_set_backstage: {
        Args: { p_event: string; p_workplace: string }
        Returns: undefined
      }
      upt_guestlist_set_backstage_workplace: {
        Args: { p_event: string; p_workplace: string }
        Returns: undefined
      }
      upt_guestlist_update_entry: {
        Args: {
          p_entry: string
          p_entry_type: string
          p_name: string
          p_notes?: string
          p_spots: number
        }
        Returns: undefined
      }
      upt_handover_candidates: {
        Args: { p_event: string; p_workplace: string }
        Returns: {
          full_name: string
          user_id: string
        }[]
      }
      upt_import_admin_provider_transactions: {
        Args: { p_mapping: string; p_rows: Json }
        Returns: Json
      }
      upt_import_ticket_sales: {
        Args: {
          p_event: string
          p_rows: Json
          p_sha256: string
          p_source: string
        }
        Returns: Json
      }
      upt_integration_audit_recent: {
        Args: { p_limit?: number }
        Returns: {
          action: string
          actor_name: string
          occurred_at: string
          provider: string
        }[]
      }
      upt_integration_credentials: {
        Args: { p_action: string; p_ciphertext?: string; p_provider?: string }
        Returns: Json
      }
      upt_inventory_asset_by_code: {
        Args: { p_code: string }
        Returns: {
          asset_code: string
          available_quantity: number
          barcode: string
          category: string
          event_id: string
          id: string
          location_label: string
          maintenance_due_at: string
          name: string
          serial_number: string
          total_quantity: number
          workplace_id: string
        }[]
      }
      upt_inventory_health: {
        Args: never
        Returns: {
          available_quantity: number
          damaged_quantity: number
          event_id: string
          issued_quantity: number
          item_count: number
          low_stock_count: number
          missing_quantity: number
          total_quantity: number
          workplace_id: string
        }[]
      }
      upt_is_admin: { Args: { uid?: string }; Returns: boolean }
      upt_is_approved: { Args: never; Returns: boolean }
      upt_is_driver_supervisor: {
        Args: { p_event: string; p_uid?: string }
        Returns: boolean
      }
      upt_is_responsible: {
        Args: { event_uuid: string; uid?: string; workplace_uuid?: string }
        Returns: boolean
      }
      upt_issue_inventory: {
        Args: {
          p_item: string
          p_notes?: string
          p_quantity: number
          p_user: string
        }
        Returns: string
      }
      upt_leadership_assign: {
        Args: { p_slot: string; p_user: string }
        Returns: Json
      }
      upt_lock_timesheet: { Args: { p_timesheet: string }; Returns: undefined }
      upt_manage_own_notification_inbox: {
        Args: { p_action: string; p_notification?: string }
        Returns: number
      }
      upt_manager_live_sessions: {
        Args: never
        Returns: {
          event_id: string
          session_id: string
          shift_id: string
          started_at: string
          user_id: string
          workplace_id: string
          workplace_name: string
        }[]
      }
      upt_manager_live_sessions_with_names: {
        Args: never
        Returns: {
          event_id: string
          full_name: string
          session_id: string
          shift_id: string
          started_at: string
          user_id: string
          workplace_id: string
          workplace_name: string
        }[]
      }
      upt_mark_chat_read: { Args: { p_channel: string }; Returns: undefined }
      upt_mark_notification_read: {
        Args: { p_notification: string }
        Returns: undefined
      }
      upt_mark_own_profile_complete: { Args: never; Returns: boolean }
      upt_marketplace_claims: {
        Args: never
        Returns: {
          claim_id: string
          claimant_id: string
          claimant_name: string
          created_at: string
          current_assignee_id: string
          current_assignee_name: string
          event_name: string
          reason: string
          scheduled_end: string
          scheduled_start: string
          shift_id: string
          status: string
          workplace_name: string
        }[]
      }
      upt_marketplace_shifts: {
        Args: never
        Returns: {
          claim_pending: boolean
          event_id: string
          event_name: string
          marketplace_note: string
          role_name: string
          scheduled_end: string
          scheduled_start: string
          shift_id: string
          shift_kind: string
          workplace_id: string
          workplace_name: string
        }[]
      }
      upt_moderate_message: {
        Args: { p_message: string; p_reason: string }
        Returns: undefined
      }
      upt_my_portal_assignments: {
        Args: never
        Returns: {
          approved: boolean
          portal: string
          revoked_at: string
          role: string
        }[]
      }
      upt_my_promotion_assignment_summary: {
        Args: never
        Returns: {
          in_progress: number
          not_started: number
          unclassified: number
        }[]
      }
      upt_notification_badge_count: { Args: never; Returns: number }
      upt_operational_alerts: {
        Args: never
        Returns: {
          active_staff: number
          detected_at: string
          event_id: string
          id: string
          kind: string
          minimum_staff: number
          observed_minutes: number
          planned_end: string
          planned_start: string
          shift_id: string
          threshold_minutes: number
          user_id: string
          workplace_id: string
        }[]
      }
      upt_ordinary_staff_cashier_ready: { Args: never; Returns: boolean }
      upt_own_profile_details: {
        Args: never
        Returns: {
          date_of_birth: string
          email: string
          full_name: string
          home_address: string
          iban: string
          id: string
          national_register_number: string
          phone_number: string
          profile_photo_url: string
        }[]
      }
      upt_own_register_admin_close_review: {
        Args: {
          p_confirmed: boolean
          p_event: string
          p_receipt: string
          p_workplace: string
        }
        Returns: Json
      }
      upt_own_register_admin_photos: {
        Args: { p_event: string; p_tiles: string[]; p_workplace: string }
        Returns: Json
      }
      upt_own_register_admin_receipt: {
        Args: { p_event: string; p_receipt: string; p_workplace: string }
        Returns: Json
      }
      upt_own_register_admin_report: {
        Args: { p_event: string; p_workplace?: string }
        Returns: Json
      }
      upt_own_register_admin_request_review: {
        Args: {
          p_confirmed: boolean
          p_event: string
          p_reason: string
          p_receipt: string
          p_request: string
          p_workplace: string
        }
        Returns: Json
      }
      upt_own_register_admin_review_page: {
        Args: { p_after_case: string; p_event: string; p_workplace?: string }
        Returns: Json
      }
      upt_own_register_admin_save_tile: {
        Args: {
          p_color: string
          p_description: string
          p_event: string
          p_inventory: string
          p_label: string
          p_menu: string
          p_photo_jpeg?: string
          p_price: number
          p_station: string
          p_tile: string
          p_workplace: string
        }
        Returns: string
      }
      upt_own_register_admin_snapshot: {
        Args: { p_event: string; p_workplace?: string }
        Returns: Json
      }
      upt_own_register_apply_template: {
        Args: { p_event: string; p_station: string; p_workplace: string }
        Returns: number
      }
      upt_own_register_archive_tile: {
        Args: {
          p_event: string
          p_station: string
          p_tile: string
          p_workplace: string
        }
        Returns: undefined
      }
      upt_own_register_configure: {
        Args: {
          p_enabled: boolean
          p_event: string
          p_mode: string
          p_station: string
          p_workplace: string
        }
        Returns: undefined
      }
      upt_own_register_reorder: {
        Args: {
          p_event: string
          p_menu: string
          p_order: string[]
          p_station: string
          p_workplace: string
        }
        Returns: undefined
      }
      upt_own_register_save_template: {
        Args: { p_event: string; p_station: string; p_workplace: string }
        Returns: number
      }
      upt_own_register_save_tile: {
        Args: {
          p_color: string
          p_description: string
          p_event: string
          p_inventory: string
          p_label: string
          p_menu: string
          p_price: number
          p_station: string
          p_tile: string
          p_workplace: string
        }
        Returns: string
      }
      upt_own_register_staff_operational: {
        Args: {
          p_command: string
          p_event?: string
          p_half_pieces?: number
          p_received?: number
          p_request?: string
          p_session?: string
          p_station?: string
          p_tariff?: number
          p_tender_clear?: boolean
          p_tiles?: Json
          p_workplace?: string
        }
        Returns: Json
      }
      upt_own_register_staff_transport: {
        Args: {
          p_command: string
          p_event?: string
          p_half_pieces?: number
          p_received?: number
          p_request?: string
          p_session?: string
          p_station?: string
          p_tariff?: number
          p_tender_clear?: boolean
          p_tiles?: Json
          p_workplace?: string
        }
        Returns: Json
      }
      upt_own_register_template_edit: {
        Args: {
          p_action: string
          p_change: Json
          p_revision: string
          p_station: string
        }
        Returns: undefined
      }
      upt_own_register_template_photos: {
        Args: { p_items: string[]; p_station: string }
        Returns: Json
      }
      upt_own_register_template_snapshot: {
        Args: { p_station: string }
        Returns: Json
      }
      upt_own_workplace_preference: { Args: never; Returns: string }
      upt_prepare_artist_contract_signing: {
        Args: {
          p_recipient_email: string
          p_source_sha256: string
          p_version: number
          p_version_id: string
        }
        Returns: string
      }
      upt_private_chat_peers: {
        Args: never
        Returns: {
          channel_id: string
          full_name: string
          phone_number: string
          profile_photo_url: string
          user_id: string
        }[]
      }
      upt_profile_workplace_options: {
        Args: never
        Returns: {
          id: string
          name: string
        }[]
      }
      upt_promotion_chat_allowed: { Args: never; Returns: boolean }
      upt_promotion_chat_mark_read: {
        Args: { p_room: string }
        Returns: undefined
      }
      upt_promotion_chat_readers: {
        Args: { p_message: string }
        Returns: {
          full_name: string
          read_at: string
          user_id: string
        }[]
      }
      upt_promotion_chat_unread_counts: {
        Args: never
        Returns: {
          room: string
          unread_count: number
        }[]
      }
      upt_promotion_directory: {
        Args: never
        Returns: {
          full_name: string
          id: string
          portal_label: string
          profile_photo_url: string
        }[]
      }
      upt_promotion_is_blocked: { Args: { p_user?: string }; Returns: boolean }
      upt_promotion_presence: {
        Args: never
        Returns: {
          last_seen_at: string
          user_id: string
        }[]
      }
      upt_promotion_presence_ping: { Args: never; Returns: undefined }
      upt_push_delivery_config: {
        Args: never
        Returns: {
          vapid_private_key: string
          vapid_public_key: string
          webhook_secret: string
        }[]
      }
      upt_push_public_key: { Args: never; Returns: string }
      upt_qr_request: {
        Args: {
          p_contact_confirmed?: boolean
          p_early_reason?: string
          p_remote?: boolean
        }
        Returns: Json
      }
      upt_reassign_shift: {
        Args: { p_reason: string; p_shift: string; p_user: string }
        Returns: undefined
      }
      upt_receive_invoice_inventory: {
        Args: {
          p_item: string
          p_line: string
          p_quantity: number
          p_request: string
        }
        Returns: boolean
      }
      upt_recovery_readiness: { Args: never; Returns: Json }
      upt_register_layout_event_assign: {
        Args: {
          p_event: string
          p_layout: string
          p_station: string
          p_workplace: string
        }
        Returns: Json
      }
      upt_register_layout_event_change_pending: {
        Args: {
          p_event: string
          p_generation: string
          p_layout: string
          p_station: string
          p_workplace: string
        }
        Returns: Json
      }
      upt_register_layout_event_recheck: {
        Args: { p_event: string; p_station: string; p_workplace: string }
        Returns: Json
      }
      upt_register_layout_event_status: {
        Args: { p_event: string; p_station: string; p_workplace: string }
        Returns: Json
      }
      upt_register_layout_library_list: {
        Args: { p_station: string }
        Returns: Json
      }
      upt_register_layout_library_load: {
        Args: { p_layout: string }
        Returns: Json
      }
      upt_register_layout_library_photos: {
        Args: { p_items: string[]; p_layout: string }
        Returns: Json
      }
      upt_register_layout_library_pick_default: {
        Args: { p_layout: string; p_station: string }
        Returns: undefined
      }
      upt_register_layout_library_save: {
        Args: {
          p_layout: string
          p_name: string
          p_revision: number
          p_station: string
          p_tiles: Json
        }
        Returns: Json
      }
      upt_remove_operational_checklist_item: {
        Args: { p_item: string }
        Returns: undefined
      }
      upt_remove_push_subscription: {
        Args: { p_endpoint: string }
        Returns: undefined
      }
      upt_remove_task_assignment: {
        Args: { p_assignment: string }
        Returns: undefined
      }
      upt_reopen_operational_checklist: {
        Args: { p_checklist: string }
        Returns: undefined
      }
      upt_report_client_error: {
        Args: {
          p_client_context?: Json
          p_error_message: string
          p_error_name: string
          p_route: string
          p_source?: string
          p_stack_trace?: string
        }
        Returns: Json
      }
      upt_report_workplace_inventory_condition: {
        Args: {
          p_condition: string
          p_item: string
          p_notes?: string
          p_phase: string
          p_quantity: number
        }
        Returns: undefined
      }
      upt_request_check_in: {
        Args: {
          p_accuracy_m?: number
          p_event: string
          p_gps_status?: string
          p_latitude?: number
          p_longitude?: number
          p_remote?: boolean
          p_selfie_path?: string
          p_workplace: string
        }
        Returns: string
      }
      upt_request_check_out: {
        Args: { p_event: string; p_notes?: string }
        Returns: string
      }
      upt_request_inventory_settlement: {
        Args: {
          p_condition: string
          p_issue: string
          p_notes?: string
          p_quantity: number
        }
        Returns: string
      }
      upt_request_shift_change: {
        Args: {
          p_reason?: string
          p_replacement?: string
          p_shift: string
          p_target_shift?: string
          p_type: string
        }
        Returns: string
      }
      upt_require_first_profile: {
        Args: { p_user: string }
        Returns: undefined
      }
      upt_resolve_incident: { Args: { p_incident: string }; Returns: undefined }
      upt_resolve_qr_resource: { Args: { p_code: string }; Returns: Json }
      upt_respond_shift: {
        Args: { p_reason?: string; p_response: string; p_shift: string }
        Returns: undefined
      }
      upt_respond_shift_change: {
        Args: { p_request: string; p_response: string }
        Returns: undefined
      }
      upt_responsible_crew_directory: {
        Args: { event_uuid: string; workplace_uuid: string }
        Returns: {
          full_name: string
          id: string
          phone_number: string
          profile_photo_url: string
        }[]
      }
      upt_responsible_event_members: {
        Args: { p_event: string; p_workplace: string }
        Returns: {
          full_name: string
          id: string
          phone_number: string
          profile_photo_url: string
        }[]
      }
      upt_restock_inventory_item: {
        Args: { p_item: string; p_notes?: string; p_quantity: number }
        Returns: undefined
      }
      upt_restore_event: {
        Args: { p_event: string; p_reason?: string }
        Returns: undefined
      }
      upt_restore_inventory_quantity: {
        Args: {
          p_condition: string
          p_item: string
          p_notes?: string
          p_quantity: number
        }
        Returns: undefined
      }
      upt_restore_platform_configuration: {
        Args: { p_version: string }
        Returns: undefined
      }
      upt_review_timesheet: {
        Args: { p_approve: boolean; p_reason?: string; p_timesheet: string }
        Returns: undefined
      }
      upt_sales_configure_item: {
        Args: {
          p_category?: string
          p_enabled: boolean
          p_item: string
          p_price_cents?: number
        }
        Returns: undefined
      }
      upt_sales_record: {
        Args: { p_item: string; p_payment_method: string; p_quantity: number }
        Returns: string
      }
      upt_sales_refund: {
        Args: { p_notes?: string; p_quantity: number; p_sale: string }
        Returns: string
      }
      upt_sales_set_opening_cash: {
        Args: {
          p_event: string
          p_opening_cash_cents: number
          p_workplace: string
        }
        Returns: undefined
      }
      upt_save_automation_rule: {
        Args: {
          p_channels: string[]
          p_cooldown_minutes: number
          p_delay_minutes: number
          p_enabled: boolean
          p_escalation_minutes: number | null
          p_key: string
          p_max_retries: number
          p_reminder_minutes: number | null
        }
        Returns: undefined
      }
      upt_save_push_subscription:
        | {
            Args: {
              p_auth: string
              p_endpoint: string
              p_p256dh: string
              p_user_agent?: string
            }
            Returns: string
          }
        | {
            Args: {
              p_auth: string
              p_endpoint: string
              p_locale?: string
              p_p256dh: string
              p_user_agent?: string
            }
            Returns: string
          }
      upt_save_shift_handover: {
        Args: {
          p_equipment_notes?: string
          p_event: string
          p_incoming?: string
          p_mark_ready?: boolean
          p_notes?: string
          p_workplace: string
        }
        Returns: string
      }
      upt_search_chat_messages: {
        Args: {
          p_attachment_kind?: string
          p_channel: string
          p_from?: string
          p_limit?: number
          p_query?: string
          p_sender?: string
          p_to?: string
        }
        Returns: {
          attachment_kind: string
          body: string
          created_at: string
          id: string
          mentioned_user_ids: string[]
          reply_to_message_id: string
          sender_id: string
        }[]
      }
      upt_self_heal_resolve_error_report: {
        Args: { p_report: string }
        Returns: boolean
      }
      upt_send_chat_message_operation: {
        Args: {
          p_body: string
          p_channel: string
          p_operation: string
          p_reply_to?: string
        }
        Returns: string
      }
      upt_send_chat_message_operation_v2: {
        Args: {
          p_body: string
          p_channel: string
          p_mention_ids?: string[]
          p_operation: string
          p_reply_to?: string
        }
        Returns: string
      }
      upt_send_chat_photo_message_operation: {
        Args: {
          p_attachment_path: string
          p_body: string
          p_channel: string
          p_operation: string
          p_reply_to?: string
        }
        Returns: string
      }
      upt_send_chat_photo_message_operation_v2: {
        Args: {
          p_attachment_path: string
          p_body: string
          p_channel: string
          p_mention_ids?: string[]
          p_operation: string
          p_reply_to?: string
        }
        Returns: string
      }
      upt_send_message: {
        Args: { p_attachment_path?: string; p_body?: string; p_channel: string }
        Returns: string
      }
      upt_send_photo_message_operation: {
        Args: {
          p_attachment_path: string
          p_body: string
          p_channel: string
          p_operation: string
        }
        Returns: string
      }
      upt_server_transition_contract_signing: {
        Args: {
          p_envelope_id: string
          p_expected_status: string
          p_next_status: string
        }
        Returns: boolean
      }
      upt_set_admin_role_mode: { Args: { p_role: string }; Returns: string }
      upt_set_chat_mute: {
        Args: { p_channel: string; p_mode: string }
        Returns: undefined
      }
      upt_set_chat_typing: {
        Args: { p_active: boolean; p_channel: string }
        Returns: undefined
      }
      upt_set_driver_task_details:
        | {
            Args: {
              p_address: string
              p_direction: string
              p_estimated_drive_minutes: number
              p_notify_at: string
              p_passenger_name: string
              p_passenger_phone: string
              p_scheduled_at: string
              p_task: string
            }
            Returns: undefined
          }
        | {
            Args: {
              p_address: string
              p_direction: string
              p_estimated_drive_minutes: number
              p_expected_km?: number
              p_guestlist_entry?: string
              p_notify_at: string
              p_passenger_name: string
              p_passenger_phone: string
              p_scheduled_at: string
              p_task: string
            }
            Returns: undefined
          }
      upt_set_event_availability_extended: {
        Args: {
          p_breakdown: boolean
          p_event: string
          p_response: string
          p_setup: boolean
        }
        Returns: undefined
      }
      upt_set_event_availability_window: {
        Args: {
          p_available_from?: string
          p_available_until?: string
          p_breakdown: boolean
          p_event: string
          p_notes?: string
          p_response: string
          p_setup: boolean
        }
        Returns: undefined
      }
      upt_set_event_availability_with_reason: {
        Args: {
          p_breakdown: boolean
          p_event: string
          p_reason?: string
          p_response: string
          p_setup: boolean
        }
        Returns: undefined
      }
      upt_set_feature_rollout: {
        Args: {
          p_audience?: string
          p_enabled: boolean
          p_feature_key: string
          p_notes?: string
          p_rollout_percentage?: number
        }
        Returns: undefined
      }
      upt_set_inventory_asset_details: {
        Args: {
          p_asset_code?: string
          p_barcode?: string
          p_item: string
          p_kind: string
          p_serial_number?: string
        }
        Returns: undefined
      }
      upt_set_operational_checklist_item: {
        Args: { p_complete: boolean; p_item: string; p_photo_path?: string }
        Returns: undefined
      }
      upt_set_own_workplace_preference: {
        Args: { p_workplace?: string }
        Returns: undefined
      }
      upt_set_shift_marketplace: {
        Args: { p_note?: string; p_open: boolean; p_shift: string }
        Returns: undefined
      }
      upt_settle_inventory_issue: {
        Args: {
          p_condition: string
          p_issue: string
          p_notes?: string
          p_quantity: number
        }
        Returns: undefined
      }
      upt_shift_change_candidates: {
        Args: { p_shift: string }
        Returns: {
          full_name: string
          user_id: string
        }[]
      }
      upt_shift_change_requests: {
        Args: never
        Returns: {
          created_at: string
          decided_at: string
          decision_reason: string
          event_id: string
          id: string
          is_stale: boolean
          reason: string
          replacement_name: string
          replacement_responded_at: string
          replacement_response: string
          replacement_user_id: string
          requester_id: string
          requester_name: string
          shift_id: string
          source_role_name: string
          source_scheduled_end: string
          source_scheduled_start: string
          source_workplace_name: string
          status: string
          target_role_name: string
          target_scheduled_end: string
          target_scheduled_start: string
          target_shift_id: string
          target_workplace_name: string
          type: string
          updated_at: string
          workplace_id: string
        }[]
      }
      upt_shift_handover_inventory_snapshots: {
        Args: never
        Returns: {
          handover_id: string
          inventory_snapshot: Json
        }[]
      }
      upt_shift_handovers: {
        Args: never
        Returns: {
          accepted_at: string
          created_at: string
          equipment_notes: string
          event_id: string
          id: string
          incoming_name: string
          incoming_responsible_id: string
          notes: string
          open_incident_ids: string[]
          open_task_ids: string[]
          outgoing_name: string
          outgoing_responsible_id: string
          ready_at: string
          status: string
          updated_at: string
          workplace_id: string
        }[]
      }
      upt_snapshot_platform_configuration: {
        Args: { p_note?: string }
        Returns: string
      }
      upt_staff_workplace_live_status: {
        Args: never
        Returns: {
          full_name: string
          session_id: string
          status: string
          user_id: string
          workplace_id: string
          workplace_name: string
        }[]
      }
      upt_staff_workplace_live_status_visible: {
        Args: never
        Returns: {
          full_name: string
          session_id: string
          status: string
          user_id: string
          workplace_id: string
          workplace_name: string
        }[]
      }
      upt_start_break: { Args: { p_work_session: string }; Returns: string }
      upt_start_driving: {
        Args: {
          p_expected_km?: number
          p_latitude?: number
          p_longitude?: number
          p_task?: string
          p_work_session: string
        }
        Returns: string
      }
      upt_start_error_report_ai: {
        Args: { p_report: string }
        Returns: boolean
      }
      upt_start_promotion_task: {
        Args: { p_assignment: string }
        Returns: string
      }
      upt_start_work: {
        Args: { p_event: string; p_shift?: string }
        Returns: string
      }
      upt_stop_break: { Args: { p_break: string }; Returns: undefined }
      upt_stop_driving: {
        Args: {
          p_actual_km?: number
          p_driver_session: string
          p_latitude?: number
          p_longitude?: number
        }
        Returns: undefined
      }
      upt_stop_work: { Args: { p_work_session: string }; Returns: undefined }
      upt_submit_promotion_evidence: {
        Args: { p_assignment: string; p_sha256: string; p_storage_path: string }
        Returns: string
      }
      upt_submit_timesheet: { Args: { p_event: string }; Returns: string }
      upt_swap_candidates: {
        Args: { p_shift: string }
        Returns: {
          full_name: string
          role_name: string
          scheduled_end: string
          scheduled_start: string
          target_shift_id: string
          user_id: string
          workplace_name: string
        }[]
      }
      upt_sync_operation: {
        Args: { p_id: string; p_payload: Json; p_type: string }
        Returns: Json
      }
      upt_sync_workplace_catalog_to_event: {
        Args: { p_event: string }
        Returns: Json
      }
      upt_ticket_sales_summary: { Args: { p_event?: string }; Returns: Json }
      upt_toggle_chat_pin: {
        Args: { p_message: string; p_pinned: boolean }
        Returns: undefined
      }
      upt_update_inventory_asset_form: {
        Args: {
          p_asset_code?: string
          p_barcode?: string
          p_item: string
          p_location_label?: string
          p_maintenance_due_at?: string
          p_notes?: string
          p_reorder_threshold?: number
          p_serial_number?: string
          p_unit_cost_cents?: number
        }
        Returns: undefined
      }
      upt_update_inventory_asset_metadata: {
        Args: {
          p_asset_code?: string
          p_barcode?: string
          p_item: string
          p_last_maintenance_at?: string
          p_location_label?: string
          p_maintenance_due_at?: string
          p_notes?: string
          p_photo_path?: string
          p_purchase_date?: string
          p_reorder_threshold?: number
          p_serial_number?: string
          p_unit_cost_cents?: number
        }
        Returns: undefined
      }
      upt_update_own_profile: {
        Args: {
          p_date_of_birth?: string
          p_full_name: string
          p_home_address?: string
          p_iban?: string
          p_national_register_number?: string
          p_phone_number?: string
          p_profile_photo_path?: string
        }
        Returns: undefined
      }
      upt_update_shift: {
        Args: {
          p_end: string
          p_overlap_allowed?: boolean
          p_role_name: string
          p_shift: string
          p_shift_kind?: string
          p_start: string
        }
        Returns: undefined
      }
      upt_update_task_status: {
        Args: { p_assignment: string; p_status: string }
        Returns: string
      }
      upt_update_workplace_catalog: {
        Args: {
          p_description?: string
          p_is_active?: boolean
          p_maximum_staff?: number
          p_minimum_staff?: number
          p_name: string
          p_sort_order?: number
          p_target_staff?: number
          p_workplace: string
        }
        Returns: undefined
      }
      upt_update_workplace_catalog_item: {
        Args: {
          p_category?: string
          p_is_active?: boolean
          p_item: string
          p_name: string
          p_quantity?: number
        }
        Returns: undefined
      }
      upt_upload_scan_status: {
        Args: { p_bucket: string; p_path: string }
        Returns: string
      }
      upt_upsert_event_emergency_information: {
        Args: {
          p_assembly_point?: string
          p_emergency_number: string
          p_event: string
          p_first_aid_contact?: string
          p_procedure?: string
          p_security_contact?: string
        }
        Returns: undefined
      }
      upt_visible_operational_profiles: {
        Args: never
        Returns: {
          account_blocked: boolean
          approved: boolean
          full_name: string
          id: string
          phone_number: string
          preferred_workplace_id: string
          profile_photo_url: string
          role: string
        }[]
      }
      upt_weeztix_claim_refresh: {
        Args: { p_event_id: string; p_workplace_id: string }
        Returns: string
      }
      upt_weeztix_commit_refresh: {
        Args: {
          p_claim_id: string
          p_event_id: string
          p_new_ciphertext: string
          p_previous_ciphertext: string
          p_workplace_id: string
        }
        Returns: boolean
      }
      upt_weeztix_release_refresh: {
        Args: { p_claim_id: string; p_event_id: string; p_workplace_id: string }
        Returns: boolean
      }
      upt_weeztix_scan_secrets: {
        Args: { p_event_id: string; p_workplace_id: string }
        Returns: Json
      }
      upt_work_session_time_summary: {
        Args: { p_work_session: string }
        Returns: {
          active_break: boolean
          break_allowance_seconds: number
          break_balance_seconds: number
          break_seconds: number
          excess_break_seconds: number
          gross_seconds: number
          net_payable_seconds: number
          regular_break_seconds: number
          work_session_id: string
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
