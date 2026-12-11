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
    PostgrestVersion: "14.4"
  }
  public: {
    Tables: {
      admin_user_deletions: {
        Row: {
          cascade_delete: boolean
          created_at: string
          deleted_rows: number | null
          id: string
          metadata: Json | null
          processed_at: string | null
          processed_by: string | null
          profile_id: string
          reason: string | null
          requested_by: string | null
          requested_by_user: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          cascade_delete?: boolean
          created_at?: string
          deleted_rows?: number | null
          id?: string
          metadata?: Json | null
          processed_at?: string | null
          processed_by?: string | null
          profile_id: string
          reason?: string | null
          requested_by?: string | null
          requested_by_user?: string | null
          status?: string
        }
        Update: {
          cascade_delete?: boolean
          created_at?: string
          deleted_rows?: number | null
          id?: string
          metadata?: Json | null
          processed_at?: string | null
          processed_by?: string | null
          profile_id?: string
          reason?: string | null
          requested_by?: string | null
          requested_by_user?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_user_deletions_processed_by_fkey"
            columns: ["processed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_user_deletions_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_user_deletions_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_admin_user_deletions_requested_by_profile"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      app_settings: {
        Row: {
          id: string
          key: string
          updated_at: string
          value: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          key: string
          updated_at?: string
          value: string
        }
        Update: {
          id?: string
          key?: string
          updated_at?: string
          value?: string
        }
        Relationships: []
      }
      automatic_delivery_costs: {
        Row: {
          components: NonNullable<Json>
          cost_usd: number | null
          delivered_at: string
          id: string
          payment_id: string | null
          revenue_usd: number
          service_name: string
          subscription_id: string | null
        }
        ComputedFields: never
        Insert: {
          components: NonNullable<Json>
          cost_usd?: number | null
          delivered_at?: string
          id?: string
          payment_id?: string | null
          revenue_usd: number
          service_name: string
          subscription_id?: string | null
        }
        Update: {
          components?: NonNullable<Json>
          cost_usd?: number | null
          delivered_at?: string
          id?: string
          payment_id?: string | null
          revenue_usd?: number
          service_name?: string
          subscription_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "automatic_delivery_costs_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "binance_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automatic_delivery_costs_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      binance_payments: {
        Row: {
          amount: number
          binance_order_id: string | null
          binance_transaction_id: string | null
          checkout_url: string | null
          created_at: string
          currency: string
          delivery_lines: Json | null
          delivery_status: string | null
          description: string | null
          id: string
          merchant_trade_no: string
          notified_at: string | null
          order_id: string | null
          paid_at: string | null
          payment_channel: string
          prepay_id: string | null
          qr_content: string | null
          raw: Json | null
          read_only_reference_required: boolean
          recipient_pay_id: string | null
          requested_binance_order_id: string | null
          status: string
          subscription_ids: string[]
          transfer_cancelled_at: string | null
          transfer_discount_amount: number
          transfer_discount_percentage: number
          transfer_discount_source: string
          transfer_expires_at: string | null
          transfer_state: string | null
          transferred_at: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          binance_order_id?: string | null
          binance_transaction_id?: string | null
          checkout_url?: string | null
          created_at?: string
          currency?: string
          delivery_lines?: Json | null
          delivery_status?: string | null
          description?: string | null
          id?: string
          merchant_trade_no: string
          notified_at?: string | null
          order_id?: string | null
          paid_at?: string | null
          payment_channel?: string
          prepay_id?: string | null
          qr_content?: string | null
          raw?: Json | null
          read_only_reference_required?: boolean
          recipient_pay_id?: string | null
          requested_binance_order_id?: string | null
          status?: string
          subscription_ids?: string[]
          transfer_cancelled_at?: string | null
          transfer_discount_amount?: number
          transfer_discount_percentage?: number
          transfer_discount_source?: string
          transfer_expires_at?: string | null
          transfer_state?: string | null
          transferred_at?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          amount?: number
          binance_order_id?: string | null
          binance_transaction_id?: string | null
          checkout_url?: string | null
          created_at?: string
          currency?: string
          delivery_lines?: Json | null
          delivery_status?: string | null
          description?: string | null
          id?: string
          merchant_trade_no?: string
          notified_at?: string | null
          order_id?: string | null
          paid_at?: string | null
          payment_channel?: string
          prepay_id?: string | null
          qr_content?: string | null
          raw?: Json | null
          read_only_reference_required?: boolean
          recipient_pay_id?: string | null
          requested_binance_order_id?: string | null
          status?: string
          subscription_ids?: string[]
          transfer_cancelled_at?: string | null
          transfer_discount_amount?: number
          transfer_discount_percentage?: number
          transfer_discount_source?: string
          transfer_expires_at?: string | null
          transfer_state?: string | null
          transferred_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      blocked_email_domains: {
        Row: {
          created_at: string
          domain: string
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          domain: string
          reason?: string | null
        }
        Update: {
          created_at?: string
          domain?: string
          reason?: string | null
        }
        Relationships: []
      }
      bundle_promotions: {
        Row: {
          created_at: string
          discount_percentage: number
          headline: string | null
          id: string
          is_active: boolean
          reseller_discount_percentage: number | null
          reward_service_id: string
          sort_order: number
          trigger_service_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          discount_percentage?: number
          headline?: string | null
          id?: string
          is_active?: boolean
          reseller_discount_percentage?: number | null
          reward_service_id: string
          sort_order?: number
          trigger_service_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          discount_percentage?: number
          headline?: string | null
          id?: string
          is_active?: boolean
          reseller_discount_percentage?: number | null
          reward_service_id?: string
          sort_order?: number
          trigger_service_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bundle_promotions_reward_service_id_fkey"
            columns: ["reward_service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bundle_promotions_trigger_service_id_fkey"
            columns: ["trigger_service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      cart_snapshots: {
        Row: {
          created_at: string
          guest_id: string | null
          id: string
          items: NonNullable<Json>
          owner_id: string | null
          subtotal: number
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          guest_id?: string | null
          id?: string
          items?: NonNullable<Json>
          owner_id?: string | null
          subtotal?: number
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          guest_id?: string | null
          id?: string
          items?: NonNullable<Json>
          owner_id?: string | null
          subtotal?: number
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cart_snapshots_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "tenant_owners"
            referencedColumns: ["user_id"]
          },
        ]
      }
      categories: {
        Row: {
          color: string
          created_at: string | null
          id: string
          name: string
          sort_order: number | null
        }
        ComputedFields: never
        Insert: {
          color?: string
          created_at?: string | null
          id?: string
          name: string
          sort_order?: number | null
        }
        Update: {
          color?: string
          created_at?: string | null
          id?: string
          name?: string
          sort_order?: number | null
        }
        Relationships: []
      }
      combo_items: {
        Row: {
          combo_service_id: string | null
          created_at: string | null
          id: string
          included_service_id: string | null
          sort_order: number | null
        }
        ComputedFields: never
        Insert: {
          combo_service_id?: string | null
          created_at?: string | null
          id?: string
          included_service_id?: string | null
          sort_order?: number | null
        }
        Update: {
          combo_service_id?: string | null
          created_at?: string | null
          id?: string
          included_service_id?: string | null
          sort_order?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "combo_items_combo_service_id_fkey"
            columns: ["combo_service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "combo_items_included_service_id_fkey"
            columns: ["included_service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      combo_subscription_items: {
        Row: {
          combo_subscription_id: string | null
          created_at: string | null
          credential_email: string | null
          credential_password: string | null
          credentials_changed_at: string | null
          id: string
          profile_name: string | null
          profile_pin: string | null
          provider_account_id: string | null
          service_id: string | null
          service_name: string
          sort_order: number | null
          status: string
          subscription_id: string | null
        }
        ComputedFields: never
        Insert: {
          combo_subscription_id?: string | null
          created_at?: string | null
          credential_email?: string | null
          credential_password?: string | null
          credentials_changed_at?: string | null
          id?: string
          profile_name?: string | null
          profile_pin?: string | null
          provider_account_id?: string | null
          service_id?: string | null
          service_name: string
          sort_order?: number | null
          status?: string
          subscription_id?: string | null
        }
        Update: {
          combo_subscription_id?: string | null
          created_at?: string | null
          credential_email?: string | null
          credential_password?: string | null
          credentials_changed_at?: string | null
          id?: string
          profile_name?: string | null
          profile_pin?: string | null
          provider_account_id?: string | null
          service_id?: string | null
          service_name?: string
          sort_order?: number | null
          status?: string
          subscription_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "combo_subscription_items_provider_account_id_fkey"
            columns: ["provider_account_id"]
            isOneToOne: false
            referencedRelation: "provider_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "combo_subscription_items_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "combo_subscription_items_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      credential_changes: {
        Row: {
          changed_by: string | null
          created_at: string | null
          id: string
          new_email: string | null
          new_password: string | null
          notified_at: string | null
          old_email: string | null
          password_changed: boolean | null
          subscription_id: string | null
        }
        ComputedFields: never
        Insert: {
          changed_by?: string | null
          created_at?: string | null
          id?: string
          new_email?: string | null
          new_password?: string | null
          notified_at?: string | null
          old_email?: string | null
          password_changed?: boolean | null
          subscription_id?: string | null
        }
        Update: {
          changed_by?: string | null
          created_at?: string | null
          id?: string
          new_email?: string | null
          new_password?: string | null
          notified_at?: string | null
          old_email?: string | null
          password_changed?: boolean | null
          subscription_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "credential_changes_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      deleted_records: {
        Row: {
          client_name: string | null
          client_phone: string | null
          deleted_at: string
          deleted_by: string | null
          id: string
          label: string | null
          record: NonNullable<Json>
          record_id: string | null
          restored_at: string | null
          restored_by: string | null
          table_name: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          client_name?: string | null
          client_phone?: string | null
          deleted_at?: string
          deleted_by?: string | null
          id?: string
          label?: string | null
          record: NonNullable<Json>
          record_id?: string | null
          restored_at?: string | null
          restored_by?: string | null
          table_name: string
          user_id?: string | null
        }
        Update: {
          client_name?: string | null
          client_phone?: string | null
          deleted_at?: string
          deleted_by?: string | null
          id?: string
          label?: string | null
          record?: NonNullable<Json>
          record_id?: string | null
          restored_at?: string | null
          restored_by?: string | null
          table_name?: string
          user_id?: string | null
        }
        Relationships: []
      }
      delivered_orders_log: {
        Row: {
          delivered_at: string
          id: number
          kind: string
          ref_id: string | null
        }
        ComputedFields: never
        Insert: {
          delivered_at?: string
          id?: number
          kind: string
          ref_id?: string | null
        }
        Update: {
          delivered_at?: string
          id?: number
          kind?: string
          ref_id?: string | null
        }
        Relationships: []
      }
      expiry_email_log: {
        Row: {
          created_at: string
          id: string
          kind: string
          sent_on: string
          subscription_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          sent_on: string
          subscription_id: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          sent_on?: string
          subscription_id?: string
        }
        Relationships: []
      }
      gaming_products: {
        Row: {
          badge: string | null
          category: string
          color: string | null
          created_at: string
          denomination_amount: number | null
          game_name: string
          id: string
          image_scale: number
          image_url: string | null
          is_available: boolean
          is_featured: boolean
          owner_id: string | null
          package_name: string
          player_id_label: string
          price: number
          requires_email: boolean
          requires_player_id: boolean
          requires_server_id: boolean
          secondary_color: string | null
          server_id_label: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          badge?: string | null
          category?: string
          color?: string | null
          created_at?: string
          denomination_amount?: number | null
          game_name: string
          id?: string
          image_scale?: number
          image_url?: string | null
          is_available?: boolean
          is_featured?: boolean
          owner_id?: string | null
          package_name: string
          player_id_label?: string
          price?: number
          requires_email?: boolean
          requires_player_id?: boolean
          requires_server_id?: boolean
          secondary_color?: string | null
          server_id_label?: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          badge?: string | null
          category?: string
          color?: string | null
          created_at?: string
          denomination_amount?: number | null
          game_name?: string
          id?: string
          image_scale?: number
          image_url?: string | null
          is_available?: boolean
          is_featured?: boolean
          owner_id?: string | null
          package_name?: string
          player_id_label?: string
          price?: number
          requires_email?: boolean
          requires_player_id?: boolean
          requires_server_id?: boolean
          secondary_color?: string | null
          server_id_label?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "gaming_products_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "tenant_owners"
            referencedColumns: ["user_id"]
          },
        ]
      }
      gaming_provider_costs: {
        Row: {
          cost_per_unit: number
          created_at: string
          gaming_product_id: string
          id: string
          is_active: boolean
          linked_order_id: string | null
          notes: string | null
          owner_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cost_per_unit?: number
          created_at?: string
          gaming_product_id: string
          id?: string
          is_active?: boolean
          linked_order_id?: string | null
          notes?: string | null
          owner_id?: string | null
          updated_at?: string
        }
        Update: {
          cost_per_unit?: number
          created_at?: string
          gaming_product_id?: string
          id?: string
          is_active?: boolean
          linked_order_id?: string | null
          notes?: string | null
          owner_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "gaming_provider_costs_gaming_product_id_fkey"
            columns: ["gaming_product_id"]
            isOneToOne: false
            referencedRelation: "gaming_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gaming_provider_costs_linked_order_id_fkey"
            columns: ["linked_order_id"]
            isOneToOne: false
            referencedRelation: "gaming_topup_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gaming_provider_costs_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "tenant_owners"
            referencedColumns: ["user_id"]
          },
        ]
      }
      gaming_reseller_catalog_prices: {
        Row: {
          created_at: string
          gaming_product_id: string
          id: string
          reseller_id: string
          sale_price: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          gaming_product_id: string
          id?: string
          reseller_id: string
          sale_price: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          gaming_product_id?: string
          id?: string
          reseller_id?: string
          sale_price?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "gaming_reseller_catalog_prices_gaming_product_id_fkey"
            columns: ["gaming_product_id"]
            isOneToOne: false
            referencedRelation: "gaming_products"
            referencedColumns: ["id"]
          },
        ]
      }
      gaming_reseller_price_defaults: {
        Row: {
          created_at: string
          custom_price: number | null
          discount_percent: number | null
          gaming_product_id: string
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          custom_price?: number | null
          discount_percent?: number | null
          gaming_product_id: string
          id?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          custom_price?: number | null
          discount_percent?: number | null
          gaming_product_id?: string
          id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "gaming_reseller_price_defaults_gaming_product_id_fkey"
            columns: ["gaming_product_id"]
            isOneToOne: true
            referencedRelation: "gaming_products"
            referencedColumns: ["id"]
          },
        ]
      }
      gaming_reseller_prices: {
        Row: {
          created_at: string
          custom_price: number | null
          discount_percent: number | null
          gaming_product_id: string
          id: string
          owner_id: string | null
          reseller_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          custom_price?: number | null
          discount_percent?: number | null
          gaming_product_id: string
          id?: string
          owner_id?: string | null
          reseller_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          custom_price?: number | null
          discount_percent?: number | null
          gaming_product_id?: string
          id?: string
          owner_id?: string | null
          reseller_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "gaming_reseller_prices_gaming_product_id_fkey"
            columns: ["gaming_product_id"]
            isOneToOne: false
            referencedRelation: "gaming_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gaming_reseller_prices_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "tenant_owners"
            referencedColumns: ["user_id"]
          },
        ]
      }
      gaming_topup_orders: {
        Row: {
          admin_notes: string | null
          category: string
          client_phone: string | null
          created_at: string
          custom_price: number | null
          delivered_at: string | null
          delivered_by: string | null
          discount_percentage: number | null
          email: string | null
          gaming_product_id: string | null
          gift_card_data: string | null
          id: string
          order_code: string | null
          owner_id: string | null
          player_id: string | null
          product_name: string
          promo_code_id: string | null
          quantity: number
          receipt_url: string | null
          reseller_sale_price: number | null
          server_id: string | null
          status: string
          unit_price: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          admin_notes?: string | null
          category?: string
          client_phone?: string | null
          created_at?: string
          custom_price?: number | null
          delivered_at?: string | null
          delivered_by?: string | null
          discount_percentage?: number | null
          email?: string | null
          gaming_product_id?: string | null
          gift_card_data?: string | null
          id?: string
          order_code?: string | null
          owner_id?: string | null
          player_id?: string | null
          product_name: string
          promo_code_id?: string | null
          quantity?: number
          receipt_url?: string | null
          reseller_sale_price?: number | null
          server_id?: string | null
          status?: string
          unit_price?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          admin_notes?: string | null
          category?: string
          client_phone?: string | null
          created_at?: string
          custom_price?: number | null
          delivered_at?: string | null
          delivered_by?: string | null
          discount_percentage?: number | null
          email?: string | null
          gaming_product_id?: string | null
          gift_card_data?: string | null
          id?: string
          order_code?: string | null
          owner_id?: string | null
          player_id?: string | null
          product_name?: string
          promo_code_id?: string | null
          quantity?: number
          receipt_url?: string | null
          reseller_sale_price?: number | null
          server_id?: string | null
          status?: string
          unit_price?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "gaming_topup_orders_gaming_product_id_fkey"
            columns: ["gaming_product_id"]
            isOneToOne: false
            referencedRelation: "gaming_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gaming_topup_orders_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "tenant_owners"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "gaming_topup_orders_promo_code_id_fkey"
            columns: ["promo_code_id"]
            isOneToOne: false
            referencedRelation: "promo_codes"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          created_at: string
          customer_email: string
          expiry_date: string | null
          id: string
          notes: string | null
          owner_credit_consumed_percentage: number | null
          owner_id: string
          product_name: string
          promo_code_id: string | null
          promo_discount_percentage: number | null
          status: string
          total: number
          updated_at: string
          user_id: string
          ves_checkout_quote_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_email: string
          expiry_date?: string | null
          id?: string
          notes?: string | null
          owner_credit_consumed_percentage?: number | null
          owner_id?: string
          product_name: string
          promo_code_id?: string | null
          promo_discount_percentage?: number | null
          status?: string
          total: number
          updated_at?: string
          user_id: string
          ves_checkout_quote_id?: string | null
        }
        Update: {
          created_at?: string
          customer_email?: string
          expiry_date?: string | null
          id?: string
          notes?: string | null
          owner_credit_consumed_percentage?: number | null
          owner_id?: string
          product_name?: string
          promo_code_id?: string | null
          promo_discount_percentage?: number | null
          status?: string
          total?: number
          updated_at?: string
          user_id?: string
          ves_checkout_quote_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "orders_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "tenant_owners"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "orders_promo_code_id_fkey"
            columns: ["promo_code_id"]
            isOneToOne: false
            referencedRelation: "promo_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_ves_checkout_quote_id_fkey"
            columns: ["ves_checkout_quote_id"]
            isOneToOne: false
            referencedRelation: "ves_checkout_quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      page_events: {
        Row: {
          created_at: string
          event_type: string
          id: string
          label: string | null
          metadata: Json | null
          owner_id: string | null
          path: string
          referrer: string | null
          session_id: string
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_type?: string
          id?: string
          label?: string | null
          metadata?: Json | null
          owner_id?: string | null
          path: string
          referrer?: string | null
          session_id: string
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          event_type?: string
          id?: string
          label?: string | null
          metadata?: Json | null
          owner_id?: string | null
          path?: string
          referrer?: string | null
          session_id?: string
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "page_events_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "tenant_owners"
            referencedColumns: ["user_id"]
          },
        ]
      }
      payment_history: {
        Row: {
          amount: number
          created_at: string
          gaming_order_id: string | null
          id: string
          is_renewal: boolean | null
          merchant_payment_id: string | null
          method: string | null
          notes: string | null
          owner_credit_consumed_percentage: number | null
          promo_code_id: string | null
          promo_discount_percentage: number | null
          receipt_url: string | null
          renewal_days: number | null
          renewal_service_id: string | null
          status: string
          subscription_id: string | null
          updated_at: string
          user_id: string
          ves_checkout_order_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number
          created_at?: string
          gaming_order_id?: string | null
          id?: string
          is_renewal?: boolean | null
          merchant_payment_id?: string | null
          method?: string | null
          notes?: string | null
          owner_credit_consumed_percentage?: number | null
          promo_code_id?: string | null
          promo_discount_percentage?: number | null
          receipt_url?: string | null
          renewal_days?: number | null
          renewal_service_id?: string | null
          status?: string
          subscription_id?: string | null
          updated_at?: string
          user_id: string
          ves_checkout_order_id?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          gaming_order_id?: string | null
          id?: string
          is_renewal?: boolean | null
          merchant_payment_id?: string | null
          method?: string | null
          notes?: string | null
          owner_credit_consumed_percentage?: number | null
          promo_code_id?: string | null
          promo_discount_percentage?: number | null
          receipt_url?: string | null
          renewal_days?: number | null
          renewal_service_id?: string | null
          status?: string
          subscription_id?: string | null
          updated_at?: string
          user_id?: string
          ves_checkout_order_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_history_gaming_order_id_fkey"
            columns: ["gaming_order_id"]
            isOneToOne: false
            referencedRelation: "gaming_topup_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_history_merchant_payment_id_fkey"
            columns: ["merchant_payment_id"]
            isOneToOne: false
            referencedRelation: "binance_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_history_promo_code_id_fkey"
            columns: ["promo_code_id"]
            isOneToOne: false
            referencedRelation: "promo_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_history_renewal_service_id_fkey"
            columns: ["renewal_service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_history_ves_checkout_order_id_fkey"
            columns: ["ves_checkout_order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_methods: {
        Row: {
          account_info: string
          created_at: string
          id: string
          instructions: string | null
          is_active: boolean | null
          method_name: string
          method_type: string
          sort_order: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_info: string
          created_at?: string
          id?: string
          instructions?: string | null
          is_active?: boolean | null
          method_name: string
          method_type: string
          sort_order?: number | null
          updated_at?: string
        }
        Update: {
          account_info?: string
          created_at?: string
          id?: string
          instructions?: string | null
          is_active?: boolean | null
          method_name?: string
          method_type?: string
          sort_order?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string | null
          email: string | null
          id: string
          is_active: boolean | null
          is_verified: boolean | null
          owner_id: string
          pending_discount_percentage: number
          pending_discount_updated_at: string | null
          phone: string | null
          profile_phone: string | null
          updated_at: string
          user_id: string
          verificado: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name?: string | null
          email?: string | null
          id?: string
          is_active?: boolean | null
          is_verified?: boolean | null
          owner_id?: string
          pending_discount_percentage?: number
          pending_discount_updated_at?: string | null
          phone?: string | null
          profile_phone?: string | null
          updated_at?: string
          user_id: string
          verificado?: boolean
        }
        Update: {
          created_at?: string
          display_name?: string | null
          email?: string | null
          id?: string
          is_active?: boolean | null
          is_verified?: boolean | null
          owner_id?: string
          pending_discount_percentage?: number
          pending_discount_updated_at?: string | null
          phone?: string | null
          profile_phone?: string | null
          updated_at?: string
          user_id?: string
          verificado?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "profiles_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "tenant_owners"
            referencedColumns: ["user_id"]
          },
        ]
      }
      promo_code_redemptions: {
        Row: {
          created_at: string
          customer_user_id: string
          discount_percentage_applied: number
          id: string
          order_id: string | null
          owner_reward_percentage_credited: number
          promo_code_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_user_id: string
          discount_percentage_applied: number
          id?: string
          order_id?: string | null
          owner_reward_percentage_credited: number
          promo_code_id: string
        }
        Update: {
          created_at?: string
          customer_user_id?: string
          discount_percentage_applied?: number
          id?: string
          order_id?: string | null
          owner_reward_percentage_credited?: number
          promo_code_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "promo_code_redemptions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promo_code_redemptions_promo_code_id_fkey"
            columns: ["promo_code_id"]
            isOneToOne: false
            referencedRelation: "promo_codes"
            referencedColumns: ["id"]
          },
        ]
      }
      promo_codes: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          id: string
          is_active: boolean
          max_uses: number
          owner_user_id: string
          reward_percentage: number
          updated_at: string
          uses_count: number
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          max_uses: number
          owner_user_id: string
          reward_percentage?: number
          updated_at?: string
          uses_count?: number
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          max_uses?: number
          owner_user_id?: string
          reward_percentage?: number
          updated_at?: string
          uses_count?: number
        }
        Relationships: []
      }
      provider_accounts: {
        Row: {
          created_at: string | null
          credential_email: string
          credential_password: string
          expiry_date: string | null
          extra_profile_email_1: string | null
          extra_profile_email_2: string | null
          extra_profile_target_service: string | null
          force_available: boolean
          id: string
          is_active: boolean | null
          notes: string | null
          parent_account_id: string | null
          provider_id: string | null
          service_name: string
          stock_creation_request_id: string | null
          total_profiles: number
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          credential_email: string
          credential_password: string
          expiry_date?: string | null
          extra_profile_email_1?: string | null
          extra_profile_email_2?: string | null
          extra_profile_target_service?: string | null
          force_available?: boolean
          id?: string
          is_active?: boolean | null
          notes?: string | null
          parent_account_id?: string | null
          provider_id?: string | null
          service_name: string
          stock_creation_request_id?: string | null
          total_profiles?: number
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          credential_email?: string
          credential_password?: string
          expiry_date?: string | null
          extra_profile_email_1?: string | null
          extra_profile_email_2?: string | null
          extra_profile_target_service?: string | null
          force_available?: boolean
          id?: string
          is_active?: boolean | null
          notes?: string | null
          parent_account_id?: string | null
          provider_id?: string | null
          service_name?: string
          stock_creation_request_id?: string | null
          total_profiles?: number
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "provider_accounts_parent_account_id_fkey"
            columns: ["parent_account_id"]
            isOneToOne: false
            referencedRelation: "provider_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      provider_cost_history_log: {
        Row: {
          changed_at: string
          id: string
          total_cost: number
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          id?: string
          total_cost: number
        }
        Update: {
          changed_at?: string
          id?: string
          total_cost?: number
        }
        Relationships: []
      }
      provider_costs: {
        Row: {
          account_email: string | null
          cost_per_account: number
          cost_per_profile: number | null
          created_at: string | null
          id: string
          inventory_profile_id: string | null
          is_active: boolean | null
          linked_subscription_id: string | null
          notes: string | null
          owner_id: string | null
          profiles_per_account: number
          provider_account_id: string | null
          provider_id: string | null
          purchase_amount: number | null
          purchase_currency: string | null
          purchase_provider: string | null
          purchase_usd_rate: number | null
          sale_price_per_profile: number | null
          service_id: string | null
          service_name: string
          tipo: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          account_email?: string | null
          cost_per_account?: number
          cost_per_profile?: never
          created_at?: string | null
          id?: string
          inventory_profile_id?: string | null
          is_active?: boolean | null
          linked_subscription_id?: string | null
          notes?: string | null
          owner_id?: string | null
          profiles_per_account?: number
          provider_account_id?: string | null
          provider_id?: string | null
          purchase_amount?: number | null
          purchase_currency?: string | null
          purchase_provider?: string | null
          purchase_usd_rate?: number | null
          sale_price_per_profile?: number | null
          service_id?: string | null
          service_name: string
          tipo?: string | null
          updated_at?: string | null
        }
        Update: {
          account_email?: string | null
          cost_per_account?: number
          cost_per_profile?: never
          created_at?: string | null
          id?: string
          inventory_profile_id?: string | null
          is_active?: boolean | null
          linked_subscription_id?: string | null
          notes?: string | null
          owner_id?: string | null
          profiles_per_account?: number
          provider_account_id?: string | null
          provider_id?: string | null
          purchase_amount?: number | null
          purchase_currency?: string | null
          purchase_provider?: string | null
          purchase_usd_rate?: number | null
          sale_price_per_profile?: number | null
          service_id?: string | null
          service_name?: string
          tipo?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "provider_costs_inventory_profile_id_fkey"
            columns: ["inventory_profile_id"]
            isOneToOne: false
            referencedRelation: "provider_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "provider_costs_linked_subscription_id_fkey"
            columns: ["linked_subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "provider_costs_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "tenant_owners"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "provider_costs_provider_account_id_fkey"
            columns: ["provider_account_id"]
            isOneToOne: false
            referencedRelation: "provider_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "provider_costs_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "providers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "provider_costs_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      provider_portals: {
        Row: {
          api_key_created_at: string | null
          api_key_hash: string | null
          api_last_synced_at: string | null
          created_at: string
          id: string
          is_active: boolean
          last_used_at: string | null
          provider_name: string
          token: string
        }
        ComputedFields: never
        Insert: {
          api_key_created_at?: string | null
          api_key_hash?: string | null
          api_last_synced_at?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          last_used_at?: string | null
          provider_name: string
          token?: string
        }
        Update: {
          api_key_created_at?: string | null
          api_key_hash?: string | null
          api_last_synced_at?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          last_used_at?: string | null
          provider_name?: string
          token?: string
        }
        Relationships: []
      }
      provider_profiles: {
        Row: {
          assigned_name: string | null
          blocked: boolean
          combo_item_id: string | null
          encrypted_pin: string | null
          id: string
          name: string
          provider_account_id: string
          slot: number
          subscription_id: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_name?: string | null
          blocked?: boolean
          combo_item_id?: string | null
          encrypted_pin?: string | null
          id?: string
          name: string
          provider_account_id: string
          slot: number
          subscription_id?: string | null
        }
        Update: {
          assigned_name?: string | null
          blocked?: boolean
          combo_item_id?: string | null
          encrypted_pin?: string | null
          id?: string
          name?: string
          provider_account_id?: string
          slot?: number
          subscription_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "provider_profiles_combo_item_id_fkey"
            columns: ["combo_item_id"]
            isOneToOne: true
            referencedRelation: "combo_subscription_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "provider_profiles_provider_account_id_fkey"
            columns: ["provider_account_id"]
            isOneToOne: false
            referencedRelation: "provider_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "provider_profiles_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      provider_submissions: {
        Row: {
          admin_note: string | null
          available_qty: number | null
          combo_items: string | null
          cost: number
          created_at: string
          duration_label: string | null
          id: string
          kind: string
          notes: string | null
          portal_id: string | null
          previous_cost: number | null
          product_name: string
          profiles_per_account: number
          promo_ends_at: string | null
          promo_starts_at: string | null
          provider_name: string
          provider_row_id: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          admin_note?: string | null
          available_qty?: number | null
          combo_items?: string | null
          cost: number
          created_at?: string
          duration_label?: string | null
          id?: string
          kind: string
          notes?: string | null
          portal_id?: string | null
          previous_cost?: number | null
          product_name: string
          profiles_per_account?: number
          promo_ends_at?: string | null
          promo_starts_at?: string | null
          provider_name: string
          provider_row_id?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Update: {
          admin_note?: string | null
          available_qty?: number | null
          combo_items?: string | null
          cost?: number
          created_at?: string
          duration_label?: string | null
          id?: string
          kind?: string
          notes?: string | null
          portal_id?: string | null
          previous_cost?: number | null
          product_name?: string
          profiles_per_account?: number
          promo_ends_at?: string | null
          promo_starts_at?: string | null
          provider_name?: string
          provider_row_id?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "provider_submissions_portal_id_fkey"
            columns: ["portal_id"]
            isOneToOne: false
            referencedRelation: "provider_portals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "provider_submissions_provider_row_id_fkey"
            columns: ["provider_row_id"]
            isOneToOne: false
            referencedRelation: "providers"
            referencedColumns: ["id"]
          },
        ]
      }
      providers: {
        Row: {
          api_source_updated_at: string | null
          available_qty: number | null
          contact_phone: string | null
          cost_per_account: number
          created_at: string
          external_sku: string | null
          id: string
          is_active: boolean
          name: string
          notes: string | null
          owner_id: string | null
          product_name: string
          profiles_per_account: number
          promo_cost: number | null
          promo_ends_at: string | null
          promo_starts_at: string | null
          service_id: string | null
          stock_updated_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          api_source_updated_at?: string | null
          available_qty?: number | null
          contact_phone?: string | null
          cost_per_account?: number
          created_at?: string
          external_sku?: string | null
          id?: string
          is_active?: boolean
          name: string
          notes?: string | null
          owner_id?: string | null
          product_name: string
          profiles_per_account?: number
          promo_cost?: number | null
          promo_ends_at?: string | null
          promo_starts_at?: string | null
          service_id?: string | null
          stock_updated_at?: string | null
          updated_at?: string
        }
        Update: {
          api_source_updated_at?: string | null
          available_qty?: number | null
          contact_phone?: string | null
          cost_per_account?: number
          created_at?: string
          external_sku?: string | null
          id?: string
          is_active?: boolean
          name?: string
          notes?: string | null
          owner_id?: string | null
          product_name?: string
          profiles_per_account?: number
          promo_cost?: number | null
          promo_ends_at?: string | null
          promo_starts_at?: string | null
          service_id?: string | null
          stock_updated_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "providers_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "tenant_owners"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "providers_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          updated_at: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          updated_at?: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          updated_at?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      rate_limit_counters: {
        Row: {
          count: number
          key: string
          window_start: string
        }
        ComputedFields: never
        Insert: {
          count?: number
          key: string
          window_start: string
        }
        Update: {
          count?: number
          key?: string
          window_start?: string
        }
        Relationships: []
      }
      reseller_catalog_prices: {
        Row: {
          created_at: string
          id: string
          reseller_id: string
          sale_price: number
          service_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          reseller_id: string
          sale_price: number
          service_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          reseller_id?: string
          sale_price?: number
          service_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reseller_catalog_prices_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      reseller_message_templates: {
        Row: {
          created_at: string
          id: string
          message: string
          reseller_id: string
          template_type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          message: string
          reseller_id: string
          template_type: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          message?: string
          reseller_id?: string
          template_type?: string
          updated_at?: string
        }
        Relationships: []
      }
      reseller_price_defaults: {
        Row: {
          created_at: string
          custom_price: number | null
          discount_percent: number | null
          id: string
          service_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          custom_price?: number | null
          discount_percent?: number | null
          id?: string
          service_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          custom_price?: number | null
          discount_percent?: number | null
          id?: string
          service_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reseller_price_defaults_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: true
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      reseller_prices: {
        Row: {
          created_at: string | null
          custom_price: number | null
          discount_percent: number | null
          id: string
          owner_id: string
          reseller_id: string | null
          service_id: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          custom_price?: number | null
          discount_percent?: number | null
          id?: string
          owner_id?: string
          reseller_id?: string | null
          service_id?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          custom_price?: number | null
          discount_percent?: number | null
          id?: string
          owner_id?: string
          reseller_id?: string | null
          service_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reseller_prices_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "tenant_owners"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "reseller_prices_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      service_durations: {
        Row: {
          created_at: string
          duration_days: number
          id: string
          is_available: boolean
          label: string
          price: number
          service_id: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          duration_days: number
          id?: string
          is_available?: boolean
          label: string
          price: number
          service_id: string
          sort_order?: number
        }
        Update: {
          created_at?: string
          duration_days?: number
          id?: string
          is_available?: boolean
          label?: string
          price?: number
          service_id?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "service_durations_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      service_price_promotions: {
        Row: {
          activated_at: string | null
          created_at: string
          created_by: string | null
          ends_at: string
          finished_at: string | null
          id: string
          label: string | null
          promo_price: number
          regular_price: number | null
          service_id: string
          starts_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          activated_at?: string | null
          created_at?: string
          created_by?: string | null
          ends_at: string
          finished_at?: string | null
          id?: string
          label?: string | null
          promo_price: number
          regular_price?: number | null
          service_id: string
          starts_at?: string
          status?: string
        }
        Update: {
          activated_at?: string | null
          created_at?: string
          created_by?: string | null
          ends_at?: string
          finished_at?: string | null
          id?: string
          label?: string | null
          promo_price?: number
          regular_price?: number | null
          service_id?: string
          starts_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "service_price_promotions_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      service_reviews: {
        Row: {
          comment: string | null
          created_at: string
          id: string
          is_approved: boolean
          rating: number
          reviewer_display_name: string | null
          service_id: string | null
          service_name_snapshot: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          comment?: string | null
          created_at?: string
          id?: string
          is_approved?: boolean
          rating: number
          reviewer_display_name?: string | null
          service_id?: string | null
          service_name_snapshot?: string | null
          user_id?: string | null
        }
        Update: {
          comment?: string | null
          created_at?: string
          id?: string
          is_approved?: boolean
          rating?: number
          reviewer_display_name?: string | null
          service_id?: string | null
          service_name_snapshot?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "service_reviews_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      services: {
        Row: {
          account_type: string | null
          automatic_delivery: boolean
          badge: string | null
          category: string
          color: string | null
          created_at: string
          description: string
          duration_days: number | null
          group_name: string | null
          id: string
          image_scale: number
          image_url: string
          is_available: boolean
          is_featured: boolean
          is_renewable: boolean
          is_upcoming: boolean
          manual_out_of_stock: boolean
          name: string
          owner_id: string
          plan_badge: string | null
          plan_type: string
          price: number
          promo_ends_at: string | null
          promo_regular_price: number | null
          quality_label: string | null
          requires_email: boolean
          requires_password: boolean
          screen_count: number | null
          secondary_color: string | null
          sort_order: number
          terms: string | null
          tier_name: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_type?: string | null
          automatic_delivery?: boolean
          badge?: string | null
          category?: string
          color?: string | null
          created_at?: string
          description?: string
          duration_days?: number | null
          group_name?: string | null
          id?: string
          image_scale?: number
          image_url?: string
          is_available?: boolean
          is_featured?: boolean
          is_renewable?: boolean
          is_upcoming?: boolean
          manual_out_of_stock?: boolean
          name: string
          owner_id?: string
          plan_badge?: string | null
          plan_type?: string
          price?: number
          promo_ends_at?: string | null
          promo_regular_price?: number | null
          quality_label?: string | null
          requires_email?: boolean
          requires_password?: boolean
          screen_count?: number | null
          secondary_color?: string | null
          sort_order?: number
          terms?: string | null
          tier_name?: string | null
          updated_at?: string
        }
        Update: {
          account_type?: string | null
          automatic_delivery?: boolean
          badge?: string | null
          category?: string
          color?: string | null
          created_at?: string
          description?: string
          duration_days?: number | null
          group_name?: string | null
          id?: string
          image_scale?: number
          image_url?: string
          is_available?: boolean
          is_featured?: boolean
          is_renewable?: boolean
          is_upcoming?: boolean
          manual_out_of_stock?: boolean
          name?: string
          owner_id?: string
          plan_badge?: string | null
          plan_type?: string
          price?: number
          promo_ends_at?: string | null
          promo_regular_price?: number | null
          quality_label?: string | null
          requires_email?: boolean
          requires_password?: boolean
          screen_count?: number | null
          secondary_color?: string | null
          sort_order?: number
          terms?: string | null
          tier_name?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "services_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "tenant_owners"
            referencedColumns: ["user_id"]
          },
        ]
      }
      stock_purchase_cost_history: {
        Row: {
          amount: number
          cost_id: string
          currency: string
          id: string
          inventory_profile_id: string | null
          provider_account_id: string | null
          provider_id: string | null
          provider_name: string | null
          recorded_at: string
          units: number
          usd_rate: number
        }
        ComputedFields: never
        Insert: {
          amount: number
          cost_id: string
          currency: string
          id?: string
          inventory_profile_id?: string | null
          provider_account_id?: string | null
          provider_id?: string | null
          provider_name?: string | null
          recorded_at?: string
          units: number
          usd_rate: number
        }
        Update: {
          amount?: number
          cost_id?: string
          currency?: string
          id?: string
          inventory_profile_id?: string | null
          provider_account_id?: string | null
          provider_id?: string | null
          provider_name?: string | null
          recorded_at?: string
          units?: number
          usd_rate?: number
        }
        Relationships: []
      }
      stock_reservations: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          quantity: number
          service_name_key: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          quantity?: number
          service_name_key: string
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          quantity?: number
          service_name_key?: string
          user_id?: string
        }
        Relationships: []
      }
      streaming_sale_margins: {
        Row: {
          components: NonNullable<Json>
          cost_recorded_at: string | null
          cost_usd: number | null
          is_renewal: boolean
          payment_id: string
          revenue_usd: number | null
          service_name: string
          sold_at: string
          subscription_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          components?: NonNullable<Json>
          cost_recorded_at?: string | null
          cost_usd?: number | null
          is_renewal: boolean
          payment_id: string
          revenue_usd?: number | null
          service_name: string
          sold_at: string
          subscription_id: string
          user_id: string
        }
        Update: {
          components?: NonNullable<Json>
          cost_recorded_at?: string | null
          cost_usd?: number | null
          is_renewal?: boolean
          payment_id?: string
          revenue_usd?: number | null
          service_name?: string
          sold_at?: string
          subscription_id?: string
          user_id?: string
        }
        Relationships: []
      }
      subscriptions: {
        Row: {
          client_phone: string | null
          created_at: string
          credential_email: string | null
          credential_password: string | null
          custom_price: number | null
          discount_percentage: number | null
          duration_days: number
          id: string
          is_trial: boolean
          last_renewal: string | null
          next_renewal: string
          owner_id: string
          profile_name: string | null
          profile_pin: string | null
          promo_code_id: string | null
          provider_account_id: string | null
          purchase_days: number | null
          receipt_url: string | null
          renewal_requested_at: string | null
          reposicion_started_at: string | null
          requested_email: string | null
          requested_password: string | null
          reseller_sale_price: number | null
          service_id: string | null
          service_name: string
          status: string
          subscription_code: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          client_phone?: string | null
          created_at?: string
          credential_email?: string | null
          credential_password?: string | null
          custom_price?: number | null
          discount_percentage?: number | null
          duration_days?: number
          id?: string
          is_trial?: boolean
          last_renewal?: string | null
          next_renewal?: string
          owner_id?: string
          profile_name?: string | null
          profile_pin?: string | null
          promo_code_id?: string | null
          provider_account_id?: string | null
          purchase_days?: number | null
          receipt_url?: string | null
          renewal_requested_at?: string | null
          reposicion_started_at?: string | null
          requested_email?: string | null
          requested_password?: string | null
          reseller_sale_price?: number | null
          service_id?: string | null
          service_name: string
          status?: string
          subscription_code?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          client_phone?: string | null
          created_at?: string
          credential_email?: string | null
          credential_password?: string | null
          custom_price?: number | null
          discount_percentage?: number | null
          duration_days?: number
          id?: string
          is_trial?: boolean
          last_renewal?: string | null
          next_renewal?: string
          owner_id?: string
          profile_name?: string | null
          profile_pin?: string | null
          promo_code_id?: string | null
          provider_account_id?: string | null
          purchase_days?: number | null
          receipt_url?: string | null
          renewal_requested_at?: string | null
          reposicion_started_at?: string | null
          requested_email?: string | null
          requested_password?: string | null
          reseller_sale_price?: number | null
          service_id?: string | null
          service_name?: string
          status?: string
          subscription_code?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "tenant_owners"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "subscriptions_promo_code_id_fkey"
            columns: ["promo_code_id"]
            isOneToOne: false
            referencedRelation: "promo_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_provider_account_id_fkey"
            columns: ["provider_account_id"]
            isOneToOne: false
            referencedRelation: "provider_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      support_operation_audit: {
        Row: {
          action: string
          commission_percent: number | null
          created_at: string
          gaming_margin_usd: number | null
          id: string
          new_status: string
          operator_id: string
          previous_status: string
          record_id: string
          table_name: string
        }
        ComputedFields: never
        Insert: {
          action?: string
          commission_percent?: number | null
          created_at?: string
          gaming_margin_usd?: number | null
          id?: string
          new_status: string
          operator_id: string
          previous_status: string
          record_id: string
          table_name: string
        }
        Update: {
          action?: string
          commission_percent?: number | null
          created_at?: string
          gaming_margin_usd?: number | null
          id?: string
          new_status?: string
          operator_id?: string
          previous_status?: string
          record_id?: string
          table_name?: string
        }
        Relationships: []
      }
      tenant_owners: {
        Row: {
          business_name: string | null
          created_at: string
          is_super_admin: boolean
          referral_code: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          business_name?: string | null
          created_at?: string
          is_super_admin?: boolean
          referral_code: string
          user_id: string
        }
        Update: {
          business_name?: string | null
          created_at?: string
          is_super_admin?: boolean
          referral_code?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      ves_checkout_quotes: {
        Row: {
          expires_at: string
          id: string
          purchase_rate: number
          regular_rate: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          expires_at: string
          id?: string
          purchase_rate: number
          regular_rate: number
          user_id: string
        }
        Update: {
          expires_at?: string
          id?: string
          purchase_rate?: number
          regular_rate?: number
          user_id?: string
        }
        Relationships: []
      }
      whatsapp_bot_config: {
        Row: {
          id: number
          secret_hash: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          id?: number
          secret_hash: string
          updated_at?: string
        }
        Update: {
          id?: number
          secret_hash?: string
          updated_at?: string
        }
        Relationships: []
      }
      whatsapp_opt_outs: {
        Row: {
          created_at: string
          phone: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          phone: string
        }
        Update: {
          created_at?: string
          phone?: string
        }
        Relationships: []
      }
      whatsapp_outbox: {
        Row: {
          attempts: number
          body: string
          claimed_at: string | null
          created_at: string
          id: string
          kind: string
          last_error: string | null
          phone: string
          scheduled_for: string
          sent_at: string | null
          status: string
          subscription_ids: string[]
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          body: string
          claimed_at?: string | null
          created_at?: string
          id?: string
          kind: string
          last_error?: string | null
          phone: string
          scheduled_for: string
          sent_at?: string | null
          status?: string
          subscription_ids?: string[]
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          attempts?: number
          body?: string
          claimed_at?: string | null
          created_at?: string
          id?: string
          kind?: string
          last_error?: string | null
          phone?: string
          scheduled_for?: string
          sent_at?: string | null
          status?: string
          subscription_ids?: string[]
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      abandoned_carts_view: {
        Row: {
          converted: boolean | null
          created_at: string | null
          display_name: string | null
          email: string | null
          guest_id: string | null
          id: string | null
          is_guest: boolean | null
          items: Json | null
          items_count: number | null
          phone: string | null
          subtotal: number | null
          updated_at: string | null
          user_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      _end_service_price_promotion: {
        Args: { _final_status: string; _promo_id: string }
        Returns: undefined
      }
      _try_decrypt_legacy: {
        Args: { key: string; val: string }
        Returns: string
      }
      _whatsapp_bot_check_secret: {
        Args: { p_secret: string }
        Returns: undefined
      }
      _whatsapp_bot_pause: { Args: { p_reason: string }; Returns: undefined }
      _whatsapp_bot_set_setting: {
        Args: { p_key: string; p_value: string }
        Returns: undefined
      }
      _whatsapp_bot_setting: {
        Args: { p_default: string; p_key: string }
        Returns: string
      }
      admin_automatic_delivery_margins: {
        Args: Record<PropertyKey, never>
        Returns: {
          cost_usd: number
          delivered_at: string
          id: string
          inventory_total_usd: number
          margin_usd: number
          revenue_usd: number
          service_name: string
          subscription_id: string
        }[]
      }
      admin_automatic_stock_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          account_id: string
          available: number
        }[]
      }
      admin_combo_subscription_costs: {
        Args: { p_subscription_ids: string[] }
        Returns: {
          component_count: number
          cost_usd: number
          recorded_cost_usd: number
          subscription_id: string
        }[]
      }
      admin_create_stock_account: {
        Args: {
          p_account: Json
          p_profiles: Json
          p_purchase?: Json
          p_request_id: string
        }
        Returns: string
      }
      admin_delete_promo_code: { Args: { p_id: string }; Returns: undefined }
      admin_fulfill_binance_manual_subscription: {
        Args: { p_subscription_id: string }
        Returns: boolean
      }
      admin_latest_streaming_margins: {
        Args: { p_subscription_ids: string[] }
        Returns: {
          cost_usd: number
          revenue_usd: number
          subscription_id: string
        }[]
      }
      admin_pending_automatic_deliveries: {
        Args: Record<PropertyKey, never>
        Returns: {
          amount: number
          currency: string
          delivery_status: string
          paid_at: string
          payment_id: string
        }[]
      }
      admin_provider_api_key: {
        Args: { p_portal_id: string; p_revoke?: boolean }
        Returns: string
      }
      admin_provider_profile_payments: {
        Args: { p_cost_ids: string[] }
        Returns: {
          applied_cost_usd: number
          approved_at: string
          configured_price: number
          cost_id: string
          is_combo_component: boolean
          is_renewal: boolean
          payment_id: string
          revenue_usd: number
          subscription_id: string
          subscription_status: string
        }[]
      }
      admin_provider_profiles: {
        Args: { p_account: string }
        Returns: {
          available: boolean
          has_pin: boolean
          id: string
          name: string
          slot: number
          status: string
          subscription_code: string
        }[]
      }
      admin_recent_binance_transfer_deliveries: {
        Args: Record<PropertyKey, never>
        Returns: {
          amount: number
          currency: string
          is_renewal: boolean
          paid_at: string
          payment_id: string
        }[]
      }
      admin_reconcile_streaming_sale: {
        Args: { p_expected_cost?: number; p_payment: string }
        Returns: {
          components: Json
          saved: boolean
          suggested_usd: number
        }[]
      }
      admin_replace_shared_subscription_access: {
        Args: {
          p_combo_item_id: string
          p_expected_email: string
          p_new_email: string
          p_new_password: string
          p_subscription_id: string
        }
        Returns: number
      }
      admin_restore_deleted_record: { Args: { p_id: string }; Returns: string }
      admin_review_combo_margin: {
        Args: { p_subscription_id: string }
        Returns: {
          components: Json
          payment_id: string
          recorded_cost_usd: number
          revenue_usd: number
          suggested_usd: number
        }[]
      }
      admin_save_provider_profiles: {
        Args: { p_account: string; p_profiles: Json }
        Returns: undefined
      }
      admin_save_stock_cost: {
        Args: {
          p_account: string
          p_amount: number
          p_currency: string
          p_profile: string
          p_provider: string
          p_usd_rate: number
        }
        Returns: undefined
      }
      admin_save_stock_purchase: {
        Args: {
          p_account: string
          p_amount: number
          p_currency: string
          p_profile_slot: number
          p_provider: string
          p_service: string
          p_supplier: string
          p_usd_rate: number
        }
        Returns: undefined
      }
      admin_save_support_access: {
        Args: {
          p_commission_percent?: number
          p_sections: string[]
          p_user_id: string
        }
        Returns: undefined
      }
      admin_set_promo_uses: {
        Args: {
          p_promo_code_id: string
          p_sync_redemptions?: boolean
          p_uses_count: number
        }
        Returns: number
      }
      admin_set_support_role: {
        Args: { p_enabled: boolean; p_user_id: string }
        Returns: undefined
      }
      admin_set_ves_rate_promotion: {
        Args: { p_ends_at: string; p_rate: number }
        Returns: undefined
      }
      admin_stock_cost_reconciliation: {
        Args: { p_offset?: number }
        Returns: {
          account_id: string
          cost_id: string
          issue: string
          paid_usd: number
          service_name: string
        }[]
      }
      admin_stock_costs: {
        Args: { p_account: string }
        Returns: {
          amount: number
          currency: string
          profile_id: string
          provider: string
          service_id: string
          supplier_id: string
          unit_usd: number
          usd_rate: number
        }[]
      }
      admin_stock_purchase_history: {
        Args: { p_account: string }
        Returns: {
          amount: number
          currency: string
          id: string
          provider_name: string
          recorded_at: string
          units: number
        }[]
      }
      admin_streaming_sale_margins: {
        Args: { p_end: string; p_offset?: number; p_start: string }
        Returns: {
          components: Json
          cost_usd: number
          is_renewal: boolean
          payment_id: string
          revenue_usd: number
          service_name: string
          sold_at: string
          subscription_id: string
          user_id: string
        }[]
      }
      admin_support_activity: {
        Args: {
          p_from: string
          p_offset?: number
          p_operator?: string
          p_outcome?: string
          p_through: string
        }
        Returns: Json
      }
      admin_support_members: {
        Args: Record<PropertyKey, never>
        Returns: {
          commission_percent: number
          email: string
          name: string
          sections: string[]
          user_id: string
        }[]
      }
      cancel_service_price_promotion: {
        Args: { _promo_id: string }
        Returns: undefined
      }
      check_and_increment_rate_limit: {
        Args: { _key: string; _max_count: number; _window_seconds: number }
        Returns: boolean
      }
      check_read_only_binance_payment: {
        Args: {
          p_cancel?: boolean
          p_checked_through: string
          p_extended?: boolean
          p_payment_id: string
          p_reference?: string
          p_transfers: Json
        }
        Returns: Json
      }
      claim_stock_unit: {
        Args: { p_service_name_key: string; p_ttl_minutes?: number }
        Returns: boolean
      }
      confirm_binance_payment: {
        Args: { p_payment_id: string; p_remote: Json }
        Returns: boolean
      }
      consume_pending_discount: { Args: { p_user_id: string }; Returns: number }
      create_ves_checkout_quote: {
        Args: Record<PropertyKey, never>
        Returns: {
          expires_at: string
          id: string
          purchase_rate: number
          regular_rate: number
        }[]
      }
      current_tenant_owner: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      delete_user_by_id: {
        Args: { target_user_id: string }
        Returns: undefined
      }
      enqueue_whatsapp_renewal_reminders: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      find_subscription_by_code: {
        Args: { p_code: string }
        Returns: {
          credential_email: string
          id: string
          profile_name: string
          service_name: string
        }[]
      }
      get_active_profile_buyer_breakdown_by_email: {
        Args: { p_emails: string[] }
        Returns: {
          account_email: string
          client_active_count: number
          client_priced_count: number
          reseller_active_count: number
          reseller_priced_count: number
        }[]
      }
      get_active_profile_counts_by_email: {
        Args: { p_emails: string[] }
        Returns: {
          account_email: string
          active_count: number
        }[]
      }
      get_active_profile_revenue_by_email: {
        Args: { p_emails: string[] }
        Returns: {
          account_email: string
          priced_count: number
          total_revenue: number
        }[]
      }
      get_combo_items_credentials: {
        Args: { _subscription_id: string }
        Returns: {
          credential_email: string
          credential_password: string
          id: string
          profile_name: string
          profile_pin: string
          service_name: string
        }[]
      }
      get_combo_items_credentials_batch: {
        Args: { _subscription_ids: string[] }
        Returns: {
          credential_email: string
          credential_password: string
          id: string
          profile_name: string
          profile_pin: string
          service_name: string
          subscription_id: string
        }[]
      }
      get_combo_stock: {
        Args: Record<PropertyKey, never>
        Returns: {
          combo_service_id: string
          profiles_available: number
        }[]
      }
      get_combo_stock_breakdown: {
        Args: Record<PropertyKey, never>
        Returns: {
          combo_name: string
          combo_service_id: string
          included_service_id: string
          included_service_name: string
          profiles_available: number
        }[]
      }
      get_default_tenant_owner: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      get_immediate_delivery_services: {
        Args: Record<PropertyKey, never>
        Returns: {
          service_id: string
        }[]
      }
      get_latest_credential_change: {
        Args: { _subscription_id: string }
        Returns: {
          new_email: string
          new_password: string
          old_email: string
        }[]
      }
      get_pending_credential_changes: {
        Args: { _subscription_ids: string[] }
        Returns: {
          created_at: string
          id: string
          new_email: string
          new_password: string
          notified_at: string
          old_email: string
          subscription_id: string
        }[]
      }
      get_provider_accounts_decrypted: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          credential_email: string
          credential_password: string
          expiry_date: string
          force_available: boolean
          id: string
          is_active: boolean
          notes: string
          provider_id: string
          service_name: string
          total_profiles: number
          updated_at: string
        }[]
      }
      get_provider_stock: {
        Args: Record<PropertyKey, never>
        Returns: {
          credential_email: string
          expiry_date: string
          extra_profile_email_1: string
          extra_profile_email_2: string
          extra_profile_target_service: string
          force_available: boolean
          id: string
          is_active: boolean
          profiles_available: number
          profiles_used: number
          service_name: string
          total_profiles: number
        }[]
      }
      get_public_reviews: {
        Args: Record<PropertyKey, never>
        Returns: {
          comment: string
          created_at: string
          display_name: string
          id: string
          rating: number
          service_name: string
        }[]
      }
      get_public_stock: {
        Args: Record<PropertyKey, never>
        Returns: {
          profiles_available: number
          service_name: string
        }[]
      }
      get_public_store_stats: {
        Args: Record<PropertyKey, never>
        Returns: {
          average_rating: number
          delivered_orders: number
          review_count: number
        }[]
      }
      get_public_top_sellers: {
        Args: { days_window?: number; limit_count?: number }
        Returns: {
          rank: number
          service_id: string
        }[]
      }
      get_reseller_demo_prices: {
        Args: Record<PropertyKey, never>
        Returns: {
          category_name: string
          category_sort_order: number
          duration_days: number
          group_name: string
          plan_type: string
          regular_price: number
          reseller_price: number
          service_id: string
          service_name: string
          service_sort_order: number
        }[]
      }
      get_reseller_ranking: {
        Args: { p_end: string; p_limit?: number; p_start: string }
        Returns: {
          display_name: string
          is_me: boolean
          rank_position: number
          revenue: number
          sales_count: number
          user_id: string
        }[]
      }
      get_subscription_cost_batch: {
        Args: { p_subscription_ids: string[] }
        Returns: {
          costo: number
          subscription_id: string
        }[]
      }
      get_subscription_credentials: {
        Args: { _subscription_id: string }
        Returns: {
          credential_email: string
          credential_password: string
          decrypt_failed: boolean
        }[]
      }
      get_subscription_profit_batch: {
        Args: { p_subscription_ids: string[] }
        Returns: {
          ganancia: number
          subscription_id: string
        }[]
      }
      get_subscription_requested_password: {
        Args: { _subscription_id: string }
        Returns: string
      }
      get_subscriptions_credentials_batch: {
        Args: { _subscription_ids: string[] }
        Returns: {
          credential_email: string
          credential_password: string
          id: string
        }[]
      }
      get_top_selling_services: {
        Args: { days_window?: number; limit_count?: number }
        Returns: {
          badge: string
          category: string
          plan_type: string
          price: number
          service_id: string
          service_name: string
          total_usd: number
          ventas_aprobadas: number
        }[]
      }
      get_ves_checkout_rates: {
        Args: Record<PropertyKey, never>
        Returns: {
          promotion_ends_at: string
          purchase_rate: number
          regular_rate: number
        }[]
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      ingest_provider_stock_prices: {
        Args: { p_key_hash: string; p_observed_at: string; p_products: Json }
        Returns: Json
      }
      is_admin_or_support: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      is_email_domain_blocked: { Args: { p_email: string }; Returns: boolean }
      is_maintenance_mode: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      is_renewal_plan_variant: {
        Args: {
          p_base_service_id: string
          p_candidate_id: string
          p_days: number
        }
        Returns: boolean
      }
      is_super_admin: { Args: { _user_id: string }; Returns: boolean }
      is_support_only: { Args: Record<PropertyKey, never>; Returns: boolean }
      my_recent_binance_transfer_deliveries: {
        Args: Record<PropertyKey, never>
        Returns: {
          delivery_status: string
          is_renewal: boolean
          payment_id: string
        }[]
      }
      normalize_whatsapp_phone: { Args: { p_raw: string }; Returns: string }
      plan_type_days: {
        Args: { p_duration_days: number; p_plan_type: string }
        Returns: number
      }
      prepare_binance_checkout: {
        Args: { p_id: string; p_lines: Json; p_total: number }
        Returns: {
          amount: number
          binance_order_id: string | null
          binance_transaction_id: string | null
          checkout_url: string | null
          created_at: string
          currency: string
          delivery_lines: Json | null
          delivery_status: string | null
          description: string | null
          id: string
          merchant_trade_no: string
          notified_at: string | null
          order_id: string | null
          paid_at: string | null
          payment_channel: string
          prepay_id: string | null
          qr_content: string | null
          raw: Json | null
          read_only_reference_required: boolean
          recipient_pay_id: string | null
          requested_binance_order_id: string | null
          status: string
          subscription_ids: string[]
          transfer_cancelled_at: string | null
          transfer_discount_amount: number
          transfer_discount_percentage: number
          transfer_discount_source: string
          transfer_expires_at: string | null
          transfer_state: string | null
          transferred_at: string | null
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "binance_payments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      prepare_binance_transfer: {
        Args: { p_id: string; p_lines: Json; p_pay_id: string; p_total: number }
        Returns: {
          amount: number
          binance_order_id: string | null
          binance_transaction_id: string | null
          checkout_url: string | null
          created_at: string
          currency: string
          delivery_lines: Json | null
          delivery_status: string | null
          description: string | null
          id: string
          merchant_trade_no: string
          notified_at: string | null
          order_id: string | null
          paid_at: string | null
          payment_channel: string
          prepay_id: string | null
          qr_content: string | null
          raw: Json | null
          read_only_reference_required: boolean
          recipient_pay_id: string | null
          requested_binance_order_id: string | null
          status: string
          subscription_ids: string[]
          transfer_cancelled_at: string | null
          transfer_discount_amount: number
          transfer_discount_percentage: number
          transfer_discount_source: string
          transfer_expires_at: string | null
          transfer_state: string | null
          transferred_at: string | null
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "binance_payments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      preview_promo_code: {
        Args: {
          p_cart_item_count: number
          p_code: string
          p_customer_user_id: string
        }
        Returns: {
          discount_percentage: number
          promo_code_id: string
          reason: string
          valid: boolean
        }[]
      }
      profit_api_subscription_emails: {
        Args: { _subscription_ids: string[] }
        Returns: {
          credential_email: string
          id: string
        }[]
      }
      provider_portal_get: { Args: { _token: string }; Returns: Json }
      provider_portal_submit: {
        Args: { _data: Json; _kind: string; _token: string }
        Returns: string
      }
      provider_submission_review: {
        Args: {
          _admin_note?: string
          _approve: boolean
          _id: string
          _store?: Json
        }
        Returns: string
      }
      receipt_storage_path: { Args: { p_url: string }; Returns: string }
      receipts_cleanup_candidates: {
        Args: { p_limit?: number; p_retention_days?: number }
        Returns: {
          created_at: string
          name: string
        }[]
      }
      receipts_cleanup_clear_references: {
        Args: { p_names: string[] }
        Returns: number
      }
      reconcile_binance_transfers: {
        Args: { p_checked_through: string; p_pay_id: string; p_transfers: Json }
        Returns: string[]
      }
      redeem_promo_code: {
        Args: {
          p_cart_item_count: number
          p_code: string
          p_customer_user_id: string
          p_order_id: string
        }
        Returns: {
          discount_percentage: number
          promo_code_id: string
        }[]
      }
      release_one_stock_unit: {
        Args: { p_service_name_key: string }
        Returns: undefined
      }
      release_stock_reservation: {
        Args: { p_service_name_key: string }
        Returns: undefined
      }
      renewal_plan_variant: {
        Args: { p_base_service_id: string; p_days: number }
        Returns: string
      }
      reserve_read_only_binance_checkout: {
        Args: {
          p_buyer: string
          p_id: string
          p_lines: Json
          p_pay_id: string
          p_total: number
        }
        Returns: {
          amount: number
          binance_order_id: string | null
          binance_transaction_id: string | null
          checkout_url: string | null
          created_at: string
          currency: string
          delivery_lines: Json | null
          delivery_status: string | null
          description: string | null
          id: string
          merchant_trade_no: string
          notified_at: string | null
          order_id: string | null
          paid_at: string | null
          payment_channel: string
          prepay_id: string | null
          qr_content: string | null
          raw: Json | null
          read_only_reference_required: boolean
          recipient_pay_id: string | null
          requested_binance_order_id: string | null
          status: string
          subscription_ids: string[]
          transfer_cancelled_at: string | null
          transfer_discount_amount: number
          transfer_discount_percentage: number
          transfer_discount_source: string
          transfer_expires_at: string | null
          transfer_state: string | null
          transferred_at: string | null
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "binance_payments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      reset_user_password: {
        Args: { new_password: string; target_user_id: string }
        Returns: undefined
      }
      resync_provider_password: {
        Args: { p_account_id: string }
        Returns: number
      }
      retry_binance_delivery: {
        Args: { p_payment_id: string }
        Returns: string
      }
      save_cart_snapshot: {
        Args: { p_guest_id?: string; p_items: Json; p_subtotal: number }
        Returns: undefined
      }
      set_combo_item_credentials: {
        Args: {
          _credential_email: string
          _credential_password: string
          _item_id: string
        }
        Returns: undefined
      }
      set_subscription_credentials: {
        Args: {
          _credential_email: string
          _credential_password: string
          _subscription_id: string
        }
        Returns: undefined
      }
      submit_service_review: {
        Args: { _comment: string; _rating: number; _service_id: string }
        Returns: string
      }
      support_customers: {
        Args: { p_offset?: number; p_search?: string }
        Returns: {
          display_name: string
          email: string
          is_active: boolean
          phone: string
          user_id: string
        }[]
      }
      support_has_section: { Args: { p_section: string }; Returns: boolean }
      support_my_sections: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      support_operate: {
        Args: { p_action: string; p_detail?: Json; p_id: string }
        Returns: undefined
      }
      support_receipt_details: {
        Args: { p_payment_ids: string[] }
        Returns: {
          id: string
          receipt_url: string
          title: string
        }[]
      }
      support_reveal_subscription_access: {
        Args: { p_item_id?: string; p_subscription_id: string }
        Returns: {
          access_password: string
          access_pin: string
        }[]
      }
      support_section_rows: {
        Args: { p_offset?: number; p_section: string }
        Returns: Json
      }
      support_subscription_access: {
        Args: { p_subscription_id: string }
        Returns: {
          access_email: string
          has_password: boolean
          has_pin: boolean
          item_id: string
          profile_name: string
          service_name: string
          status: string
        }[]
      }
      subscription_recent_approvals: {
        Args: { p_subscription_ids?: string[] }
        Returns: Json
      }
      support_subscription_dashboard: {
        Args: {
          p_customer?: string
          p_filter?: string
          p_id?: string
          p_offset?: number
          p_renewals?: boolean
          p_search?: string
          p_sort?: string
        }
        Returns: Json
      }
      support_subscription_queue: {
        Args: {
          p_customer?: string
          p_id?: string
          p_offset?: number
          p_search?: string
          p_status?: string
        }
        Returns: Json
      }
      support_subscription_reminder: {
        Args: { p_subscription_id: string }
        Returns: Json
      }
      support_update_customer_contact: {
        Args: { p_display_name: string; p_phone: string; p_user_id: string }
        Returns: undefined
      }
      support_workspace: { Args: Record<PropertyKey, never>; Returns: Json }
      sync_service_promotions: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      update_my_subscription_profile_name: {
        Args: {
          p_combo_item_id?: string
          p_name: string
          p_subscription_id: string
        }
        Returns: string
      }
      upsert_provider_account:
        | {
            Args: {
              _credential_email: string
              _credential_password: string
              _expiry_date: string
              _id: string
              _notes: string
              _provider_id: string
              _service_name: string
              _total_profiles: number
            }
            Returns: string
          }
        | {
            Args: {
              _credential_email: string
              _credential_password: string
              _expiry_date: string
              _force_available?: boolean
              _id: string
              _notes: string
              _provider_id: string
              _service_name: string
              _total_profiles: number
            }
            Returns: string
          }
      whatsapp_bot_claim: {
        Args: { p_secret: string }
        Returns: {
          body: string
          id: string
          phone: string
        }[]
      }
      whatsapp_bot_heartbeat: {
        Args: { p_connection: string; p_secret: string }
        Returns: Json
      }
      whatsapp_bot_opt_out: {
        Args: { p_phone: string; p_secret: string }
        Returns: undefined
      }
      whatsapp_bot_report: {
        Args: {
          p_error?: string
          p_id: string
          p_ok: boolean
          p_permanent?: boolean
          p_secret: string
        }
        Returns: undefined
      }
      whatsapp_bot_rotate_secret: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
    }
    Enums: {
      app_role: "admin" | "moderator" | "user" | "reseller" | "support"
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
    Enums: {
      app_role: ["admin", "moderator", "user", "reseller", "support"],
    },
  },
} as const
