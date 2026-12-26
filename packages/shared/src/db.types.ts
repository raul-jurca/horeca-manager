
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "areas": {
                  Row: {
                    "created_at": string,"grid_height": number,"grid_width": number,"id": string,"name": string,"sort_order": number,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"grid_height"?: number,"grid_width"?: number,"id"?: string,"name": string,"sort_order"?: number,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"grid_height"?: number,"grid_width"?: number,"id"?: string,"name"?: string,"sort_order"?: number,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "areas_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"dining_tables": {
                  Row: {
                    "archived_at": string | null,"area_id": string | null,"created_at": string,"height": number,"id": string,"label": string,"pos_x": number,"pos_y": number,"seats": number,"shape": string,"tenant_id": string,"updated_at": string,"width": number
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"area_id"?: string | null,"created_at"?: string,"height"?: number,"id"?: string,"label": string,"pos_x"?: number,"pos_y"?: number,"seats": number,"shape"?: string,"tenant_id": string,"updated_at"?: string,"width"?: number
                  }
                  Update: {
                    "archived_at"?: string | null,"area_id"?: string | null,"created_at"?: string,"height"?: number,"id"?: string,"label"?: string,"pos_x"?: number,"pos_y"?: number,"seats"?: number,"shape"?: string,"tenant_id"?: string,"updated_at"?: string,"width"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "dining_tables_tenant_id_area_id_fkey"
      columns: ["tenant_id","area_id"]
isOneToOne: false
      referencedRelation: "areas"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "dining_tables_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"guest_requests": {
                  Row: {
                    "assigned_to": string | null,"created_at": string,"extras": (string)[],"id": string,"kind": string,"order_id": string | null,"payment": string | null,"reopened_at": string | null,"resolved_at": string | null,"resolved_by": string | null,"secret_hash": string | null,"separate": boolean | null,"set_bill_flag": boolean,"status": string,"table_id": string,"taken_at": string | null,"taken_by": string | null,"tenant_id": string,"updated_at": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_to"?: string | null,"created_at"?: string,"extras"?: (string)[],"id"?: string,"kind": string,"order_id"?: string | null,"payment"?: string | null,"reopened_at"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"secret_hash"?: string | null,"separate"?: boolean | null,"set_bill_flag"?: boolean,"status"?: string,"table_id": string,"taken_at"?: string | null,"taken_by"?: string | null,"tenant_id": string,"updated_at"?: string,"version"?: number
                  }
                  Update: {
                    "assigned_to"?: string | null,"created_at"?: string,"extras"?: (string)[],"id"?: string,"kind"?: string,"order_id"?: string | null,"payment"?: string | null,"reopened_at"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"secret_hash"?: string | null,"separate"?: boolean | null,"set_bill_flag"?: boolean,"status"?: string,"table_id"?: string,"taken_at"?: string | null,"taken_by"?: string | null,"tenant_id"?: string,"updated_at"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "guest_requests_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guest_requests_tenant_id_order_id_fkey"
      columns: ["tenant_id","order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "guest_requests_tenant_id_table_id_fkey"
      columns: ["tenant_id","table_id"]
isOneToOne: false
      referencedRelation: "dining_tables"
      referencedColumns: ["tenant_id","id"]
    }
                  ]
                },"map_elements": {
                  Row: {
                    "area_id": string,"created_at": string,"height": number,"id": string,"kind": string,"label": string | null,"pos_x": number,"pos_y": number,"tenant_id": string,"updated_at": string,"width": number
                  }
                  ComputedFields: never
                  Insert: {
                    "area_id": string,"created_at"?: string,"height": number,"id"?: string,"kind": string,"label"?: string | null,"pos_x": number,"pos_y": number,"tenant_id": string,"updated_at"?: string,"width": number
                  }
                  Update: {
                    "area_id"?: string,"created_at"?: string,"height"?: number,"id"?: string,"kind"?: string,"label"?: string | null,"pos_x"?: number,"pos_y"?: number,"tenant_id"?: string,"updated_at"?: string,"width"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "map_elements_tenant_id_area_id_fkey"
      columns: ["tenant_id","area_id"]
isOneToOne: false
      referencedRelation: "areas"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "map_elements_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"menu_categories": {
                  Row: {
                    "created_at": string,"id": string,"name": string,"sort_order": number,"station": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"name": string,"sort_order"?: number,"station"?: string,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string,"sort_order"?: number,"station"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "menu_categories_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"menu_items": {
                  Row: {
                    "allergens": (string)[],"archived_at": string | null,"available": boolean,"category_id": string,"created_at": string,"currency": string,"description": string | null,"dietary": (string)[],"featured": boolean,"id": string,"name": string,"price_minor": number,"sort_order": number,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "allergens"?: (string)[],"archived_at"?: string | null,"available"?: boolean,"category_id": string,"created_at"?: string,"currency"?: string,"description"?: string | null,"dietary"?: (string)[],"featured"?: boolean,"id"?: string,"name": string,"price_minor": number,"sort_order"?: number,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "allergens"?: (string)[],"archived_at"?: string | null,"available"?: boolean,"category_id"?: string,"created_at"?: string,"currency"?: string,"description"?: string | null,"dietary"?: (string)[],"featured"?: boolean,"id"?: string,"name"?: string,"price_minor"?: number,"sort_order"?: number,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "menu_items_tenant_id_category_id_fkey"
      columns: ["tenant_id","category_id"]
isOneToOne: false
      referencedRelation: "menu_categories"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "menu_items_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"notifications": {
                  Row: {
                    "attempts": number,"channel": string,"created_at": string,"id": string,"last_error": string | null,"params": NonNullable<Json>,"queue_entry_id": string | null,"recipient": string | null,"redacted_at": string | null,"reservation_id": string | null,"sent_at": string | null,"status": string,"template": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"channel": string,"created_at"?: string,"id"?: string,"last_error"?: string | null,"params"?: NonNullable<Json>,"queue_entry_id"?: string | null,"recipient"?: string | null,"redacted_at"?: string | null,"reservation_id"?: string | null,"sent_at"?: string | null,"status"?: string,"template": string,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "attempts"?: number,"channel"?: string,"created_at"?: string,"id"?: string,"last_error"?: string | null,"params"?: NonNullable<Json>,"queue_entry_id"?: string | null,"recipient"?: string | null,"redacted_at"?: string | null,"reservation_id"?: string | null,"sent_at"?: string | null,"status"?: string,"template"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_tenant_id_queue_entry_id_fkey"
      columns: ["tenant_id","queue_entry_id"]
isOneToOne: false
      referencedRelation: "queue_entries"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "notifications_tenant_id_reservation_id_fkey"
      columns: ["tenant_id","reservation_id"]
isOneToOne: false
      referencedRelation: "reservations"
      referencedColumns: ["tenant_id","id"]
    }
                  ]
                },"opening_hours": {
                  Row: {
                    "closes_at": string,"created_at": string,"id": string,"opens_at": string,"tenant_id": string,"updated_at": string,"weekday": number
                  }
                  ComputedFields: never
                  Insert: {
                    "closes_at": string,"created_at"?: string,"id"?: string,"opens_at": string,"tenant_id": string,"updated_at"?: string,"weekday": number
                  }
                  Update: {
                    "closes_at"?: string,"created_at"?: string,"id"?: string,"opens_at"?: string,"tenant_id"?: string,"updated_at"?: string,"weekday"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "opening_hours_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"order_lines": {
                  Row: {
                    "bumped_at": string | null,"client_key": string,"created_at": string,"currency": string,"id": string,"menu_item_id": string | null,"name": string,"note": string | null,"order_id": string,"quantity": number,"ready_at": string | null,"send_batch": number | null,"sent_at": string | null,"served_at": string | null,"station": string,"status": string,"tenant_id": string,"unit_price_minor": number,"updated_at": string,"void_reason": string | null,"voided_at": string | null,"voided_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "bumped_at"?: string | null,"client_key": string,"created_at"?: string,"currency": string,"id"?: string,"menu_item_id"?: string | null,"name": string,"note"?: string | null,"order_id": string,"quantity": number,"ready_at"?: string | null,"send_batch"?: number | null,"sent_at"?: string | null,"served_at"?: string | null,"station": string,"status"?: string,"tenant_id": string,"unit_price_minor": number,"updated_at"?: string,"void_reason"?: string | null,"voided_at"?: string | null,"voided_by"?: string | null
                  }
                  Update: {
                    "bumped_at"?: string | null,"client_key"?: string,"created_at"?: string,"currency"?: string,"id"?: string,"menu_item_id"?: string | null,"name"?: string,"note"?: string | null,"order_id"?: string,"quantity"?: number,"ready_at"?: string | null,"send_batch"?: number | null,"sent_at"?: string | null,"served_at"?: string | null,"station"?: string,"status"?: string,"tenant_id"?: string,"unit_price_minor"?: number,"updated_at"?: string,"void_reason"?: string | null,"voided_at"?: string | null,"voided_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_lines_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_lines_tenant_id_menu_item_id_fkey"
      columns: ["tenant_id","menu_item_id"]
isOneToOne: false
      referencedRelation: "menu_items"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "order_lines_tenant_id_order_id_fkey"
      columns: ["tenant_id","order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["tenant_id","id"]
    }
                  ]
                },"orders": {
                  Row: {
                    "bill_requested_at": string | null,"client_key": string | null,"closed_at": string | null,"created_at": string,"guest_count": number,"id": string,"number": number,"opened_at": string,"opened_by": string,"split_base_minor": number | null,"split_parts": number | null,"split_seq": number,"status": string,"table_id": string,"tenant_id": string,"updated_at": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "bill_requested_at"?: string | null,"client_key"?: string | null,"closed_at"?: string | null,"created_at"?: string,"guest_count": number,"id"?: string,"number": number,"opened_at"?: string,"opened_by": string,"split_base_minor"?: number | null,"split_parts"?: number | null,"split_seq"?: number,"status"?: string,"table_id": string,"tenant_id": string,"updated_at"?: string,"version"?: number
                  }
                  Update: {
                    "bill_requested_at"?: string | null,"client_key"?: string | null,"closed_at"?: string | null,"created_at"?: string,"guest_count"?: number,"id"?: string,"number"?: number,"opened_at"?: string,"opened_by"?: string,"split_base_minor"?: number | null,"split_parts"?: number | null,"split_seq"?: number,"status"?: string,"table_id"?: string,"tenant_id"?: string,"updated_at"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "orders_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orders_tenant_id_table_id_fkey"
      columns: ["tenant_id","table_id"]
isOneToOne: false
      referencedRelation: "dining_tables"
      referencedColumns: ["tenant_id","id"]
    }
                  ]
                },"payment_lines": {
                  Row: {
                    "created_at": string,"id": string,"order_line_id": string,"payment_id": string,"quantity": number,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"order_line_id": string,"payment_id": string,"quantity": number,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"order_line_id"?: string,"payment_id"?: string,"quantity"?: number,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payment_lines_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payment_lines_tenant_id_order_line_id_fkey"
      columns: ["tenant_id","order_line_id"]
isOneToOne: false
      referencedRelation: "order_lines"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "payment_lines_tenant_id_payment_id_fkey"
      columns: ["tenant_id","payment_id"]
isOneToOne: false
      referencedRelation: "payments"
      referencedColumns: ["tenant_id","id"]
    }
                  ]
                },"payments": {
                  Row: {
                    "amount_minor": number,"client_key": string,"created_at": string,"created_by": string,"id": string,"kind": string,"method": string,"order_id": string,"split_part": number | null,"split_seq": number | null,"tenant_id": string,"tip_minor": number,"updated_at": string,"void_reason": string | null,"voided_at": string | null,"voided_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_minor": number,"client_key": string,"created_at"?: string,"created_by": string,"id"?: string,"kind"?: string,"method": string,"order_id": string,"split_part"?: number | null,"split_seq"?: number | null,"tenant_id": string,"tip_minor"?: number,"updated_at"?: string,"void_reason"?: string | null,"voided_at"?: string | null,"voided_by"?: string | null
                  }
                  Update: {
                    "amount_minor"?: number,"client_key"?: string,"created_at"?: string,"created_by"?: string,"id"?: string,"kind"?: string,"method"?: string,"order_id"?: string,"split_part"?: number | null,"split_seq"?: number | null,"tenant_id"?: string,"tip_minor"?: number,"updated_at"?: string,"void_reason"?: string | null,"voided_at"?: string | null,"voided_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "payments_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payments_tenant_id_order_id_fkey"
      columns: ["tenant_id","order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["tenant_id","id"]
    }
                  ]
                },"plan_features": {
                  Row: {
                    "feature": string,"max_areas": number | null,"max_staff": number | null,"plan_code": string
                  }
                  ComputedFields: never
                  Insert: {
                    "feature": string,"max_areas"?: number | null,"max_staff"?: number | null,"plan_code": string
                  }
                  Update: {
                    "feature"?: string,"max_areas"?: number | null,"max_staff"?: number | null,"plan_code"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "plan_features_plan_code_fkey"
      columns: ["plan_code"]
isOneToOne: false
      referencedRelation: "plans"
      referencedColumns: ["code"]
    }
                  ]
                },"plans": {
                  Row: {
                    "code": string,"name": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"name": string,"sort_order": number
                  }
                  Update: {
                    "code"?: string,"name"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    
                  ]
                },"public_page_menu": {
                  Row: {
                    "created_at": string,"item_ids": (string)[],"shown": boolean,"tenant_id": string,"title": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"item_ids"?: (string)[],"shown"?: boolean,"tenant_id": string,"title"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"item_ids"?: (string)[],"shown"?: boolean,"tenant_id"?: string,"title"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "public_page_menu_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: true
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"queue_entries": {
                  Row: {
                    "area_id": string | null,"called_at": string | null,"closed_at": string | null,"created_at": string,"created_by": string | null,"erased_at": string | null,"expires_at": string,"id": string,"joined_at": string,"name": string,"party": number,"phone": string | null,"position": number,"source": string,"status": string,"table_id": string | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "area_id"?: string | null,"called_at"?: string | null,"closed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"erased_at"?: string | null,"expires_at": string,"id"?: string,"joined_at"?: string,"name": string,"party": number,"phone"?: string | null,"position": number,"source": string,"status"?: string,"table_id"?: string | null,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "area_id"?: string | null,"called_at"?: string | null,"closed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"erased_at"?: string | null,"expires_at"?: string,"id"?: string,"joined_at"?: string,"name"?: string,"party"?: number,"phone"?: string | null,"position"?: number,"source"?: string,"status"?: string,"table_id"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "queue_entries_tenant_id_area_id_fkey"
      columns: ["tenant_id","area_id"]
isOneToOne: false
      referencedRelation: "areas"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "queue_entries_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "queue_entries_tenant_id_table_id_fkey"
      columns: ["tenant_id","table_id"]
isOneToOne: false
      referencedRelation: "dining_tables"
      referencedColumns: ["tenant_id","id"]
    }
                  ]
                },"queue_entry_secrets": {
                  Row: {
                    "access_token_hash": string,"created_at": string,"entry_id": string,"push_subscription": Json | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "access_token_hash": string,"created_at"?: string,"entry_id": string,"push_subscription"?: Json | null,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "access_token_hash"?: string,"created_at"?: string,"entry_id"?: string,"push_subscription"?: Json | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "queue_entry_secrets_tenant_id_entry_id_fkey"
      columns: ["tenant_id","entry_id"]
isOneToOne: false
      referencedRelation: "queue_entries"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "queue_entry_secrets_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"queue_events": {
                  Row: {
                    "action": string,"actor": string,"at": string,"details": NonNullable<Json>,"entry_id": string,"id": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor": string,"at"?: string,"details"?: NonNullable<Json>,"entry_id": string,"id"?: string,"tenant_id": string
                  }
                  Update: {
                    "action"?: string,"actor"?: string,"at"?: string,"details"?: NonNullable<Json>,"entry_id"?: string,"id"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "queue_events_tenant_id_entry_id_fkey"
      columns: ["tenant_id","entry_id"]
isOneToOne: false
      referencedRelation: "queue_entries"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "queue_events_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"queue_settings": {
                  Row: {
                    "accepting": boolean,"avg_turn_minutes": number,"call_timeout_minutes": number,"created_at": string,"max_party": number,"max_waiting": number,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepting"?: boolean,"avg_turn_minutes"?: number,"call_timeout_minutes"?: number,"created_at"?: string,"max_party"?: number,"max_waiting"?: number,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "accepting"?: boolean,"avg_turn_minutes"?: number,"call_timeout_minutes"?: number,"created_at"?: string,"max_party"?: number,"max_waiting"?: number,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "queue_settings_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: true
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"reservation_events": {
                  Row: {
                    "action": string,"actor": string,"at": string,"details": NonNullable<Json>,"id": string,"reservation_id": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor": string,"at"?: string,"details"?: NonNullable<Json>,"id"?: string,"reservation_id": string,"tenant_id": string
                  }
                  Update: {
                    "action"?: string,"actor"?: string,"at"?: string,"details"?: NonNullable<Json>,"id"?: string,"reservation_id"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reservation_events_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reservation_events_tenant_id_reservation_id_fkey"
      columns: ["tenant_id","reservation_id"]
isOneToOne: false
      referencedRelation: "reservations"
      referencedColumns: ["tenant_id","id"]
    }
                  ]
                },"reservation_settings": {
                  Row: {
                    "accepting": boolean,"auto_confirm_max": number,"created_at": string,"duration": number,"horizon_days": number,"max_party": number,"min_lead": number,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepting"?: boolean,"auto_confirm_max"?: number,"created_at"?: string,"duration"?: number,"horizon_days"?: number,"max_party"?: number,"min_lead"?: number,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "accepting"?: boolean,"auto_confirm_max"?: number,"created_at"?: string,"duration"?: number,"horizon_days"?: number,"max_party"?: number,"min_lead"?: number,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reservation_settings_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: true
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"reservations": {
                  Row: {
                    "closed_at": string | null,"created_at": string,"created_by": string | null,"email": string | null,"ends_at": string,"erased_at": string | null,"id": string,"manage_token_hash": string,"name": string,"note": string | null,"notify_channel": string,"party": number,"phone": string | null,"source": string,"starts_at": string,"status": string,"table_id": string | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "closed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"ends_at": string,"erased_at"?: string | null,"id"?: string,"manage_token_hash": string,"name": string,"note"?: string | null,"notify_channel"?: string,"party": number,"phone"?: string | null,"source": string,"starts_at": string,"status": string,"table_id"?: string | null,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "closed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"ends_at"?: string,"erased_at"?: string | null,"id"?: string,"manage_token_hash"?: string,"name"?: string,"note"?: string | null,"notify_channel"?: string,"party"?: number,"phone"?: string | null,"source"?: string,"starts_at"?: string,"status"?: string,"table_id"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reservations_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reservations_tenant_id_table_id_fkey"
      columns: ["tenant_id","table_id"]
isOneToOne: false
      referencedRelation: "dining_tables"
      referencedColumns: ["tenant_id","id"]
    }
                  ]
                },"table_codes": {
                  Row: {
                    "created_at": string,"replaced_at": string | null,"table_id": string,"tenant_id": string,"token": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"replaced_at"?: string | null,"table_id": string,"tenant_id": string,"token"?: string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"replaced_at"?: string | null,"table_id"?: string,"tenant_id"?: string,"token"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "table_codes_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "table_codes_tenant_id_table_id_fkey"
      columns: ["tenant_id","table_id"]
isOneToOne: false
      referencedRelation: "dining_tables"
      referencedColumns: ["tenant_id","id"]
    }
                  ]
                },"tenant_activity": {
                  Row: {
                    "action": string,"actor_kind": string,"actor_name": string | null,"actor_role": string | null,"actor_user_id": string | null,"entity": string,"entity_id": string | null,"id": number,"occurred_at": string,"order_id": string | null,"summary": NonNullable<Json>,"table_id": string | null,"table_label": string | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_kind": string,"actor_name"?: string | null,"actor_role"?: string | null,"actor_user_id"?: string | null,"entity": string,"entity_id"?: string | null,"id"?: never,"occurred_at"?: string,"order_id"?: string | null,"summary"?: NonNullable<Json>,"table_id"?: string | null,"table_label"?: string | null,"tenant_id": string
                  }
                  Update: {
                    "action"?: string,"actor_kind"?: string,"actor_name"?: string | null,"actor_role"?: string | null,"actor_user_id"?: string | null,"entity"?: string,"entity_id"?: string | null,"id"?: never,"occurred_at"?: string,"order_id"?: string | null,"summary"?: NonNullable<Json>,"table_id"?: string | null,"table_label"?: string | null,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_activity_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_invites": {
                  Row: {
                    "accepted_at": string | null,"created_at": string,"email": string,"expires_at": string | null,"id": string,"invited_by": string | null,"revoked_at": string | null,"role": string,"sent_at": string | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"created_at"?: string,"email": string,"expires_at"?: string | null,"id"?: string,"invited_by"?: string | null,"revoked_at"?: string | null,"role"?: string,"sent_at"?: string | null,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "accepted_at"?: string | null,"created_at"?: string,"email"?: string,"expires_at"?: string | null,"id"?: string,"invited_by"?: string | null,"revoked_at"?: string | null,"role"?: string,"sent_at"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_invites_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_members": {
                  Row: {
                    "active": boolean,"created_at": string,"display_name": string,"id": string,"last_seen_at": string | null,"role": Database["public"]['Enums']["tenant_role"],"tenant_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"display_name": string,"id"?: string,"last_seen_at"?: string | null,"role": Database["public"]['Enums']["tenant_role"],"tenant_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"display_name"?: string,"id"?: string,"last_seen_at"?: string | null,"role"?: Database["public"]['Enums']["tenant_role"],"tenant_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_members_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"tenants": {
                  Row: {
                    "address": string | null,"billing_anchor_day": number | null,"billing_period": string | null,"complimentary": boolean,"country": string,"created_at": string,"currency": string,"currency_symbol": string,"deactivated_at": string | null,"decimal_separator": string,"description": string | null,"id": string,"is_demo": boolean,"name": string,"next_billing_on": string | null,"og_image_url": string | null,"phone": string | null,"plan_code": string,"slug": string,"symbol_position": string,"symbol_space": boolean,"thousands_separator": string,"timezone": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"billing_anchor_day"?: number | null,"billing_period"?: string | null,"complimentary"?: boolean,"country"?: string,"created_at"?: string,"currency"?: string,"currency_symbol"?: string,"deactivated_at"?: string | null,"decimal_separator"?: string,"description"?: string | null,"id"?: string,"is_demo"?: boolean,"name": string,"next_billing_on"?: string | null,"og_image_url"?: string | null,"phone"?: string | null,"plan_code"?: string,"slug": string,"symbol_position"?: string,"symbol_space"?: boolean,"thousands_separator"?: string,"timezone"?: string,"updated_at"?: string
                  }
                  Update: {
                    "address"?: string | null,"billing_anchor_day"?: number | null,"billing_period"?: string | null,"complimentary"?: boolean,"country"?: string,"created_at"?: string,"currency"?: string,"currency_symbol"?: string,"deactivated_at"?: string | null,"decimal_separator"?: string,"description"?: string | null,"id"?: string,"is_demo"?: boolean,"name"?: string,"next_billing_on"?: string | null,"og_image_url"?: string | null,"phone"?: string | null,"plan_code"?: string,"slug"?: string,"symbol_position"?: string,"symbol_space"?: boolean,"thousands_separator"?: string,"timezone"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenants_plan_code_fkey"
      columns: ["plan_code"]
isOneToOne: false
      referencedRelation: "plans"
      referencedColumns: ["code"]
    }
                  ]
                },"user_settings": {
                  Row: {
                    "created_at": string,"theme": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"theme"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"theme"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "accept_invite":
{ Args: { "p_display_name": string,"p_invite_id": string }; Returns: {
              "member_role": string,"tenant_name": string,"tenant_slug": string
            }[]
                           },
"admin_create_tenant":
{ Args: { "p_admin_user_id": string,"p_country"?: string,"p_currency": string,"p_name": string,"p_plan_code": string,"p_slug": string,"p_timezone": string }; Returns: {
              "address": string | null,
"billing_anchor_day": number | null,
"billing_period": string | null,
"complimentary": boolean,
"country": string,
"created_at": string,
"currency": string,
"currency_symbol": string,
"deactivated_at": string | null,
"decimal_separator": string,
"description": string | null,
"id": string,
"is_demo": boolean,
"name": string,
"next_billing_on": string | null,
"og_image_url": string | null,
"phone": string | null,
"plan_code": string,
"slug": string,
"symbol_position": string,
"symbol_space": boolean,
"thousands_separator": string,
"timezone": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "tenants"
        isOneToOne: true
        isSetofReturn: false
      } },
"admin_delete_tenant":
{ Args: { "p_admin_user_id": string,"p_tenant_id": string }; Returns: undefined
                           },
"admin_get_tenant":
{ Args: { "p_admin_user_id": string,"p_tenant_id": string }; Returns: {
              "billing_anchor_day": number,"billing_days": number,"billing_period": string,"billing_state": string,"complimentary": boolean,"created_at": string,"deactivated_at": string,"id": string,"last_paid_at": string,"last_paid_by": string,"name": string,"next_billing_on": string,"slug": string
            }[]
                           },
"admin_invite_owner":
{ Args: { "p_admin_user_id": string,"p_email": string,"p_tenant_id": string }; Returns: {
              "accepted_at": string | null,
"created_at": string,
"email": string,
"expires_at": string | null,
"id": string,
"invited_by": string | null,
"revoked_at": string | null,
"role": string,
"sent_at": string | null,
"tenant_id": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "tenant_invites"
        isOneToOne: true
        isSetofReturn: false
      } },
"admin_list_invites":
{ Args: { "p_admin_user_id": string,"p_tenant_id": string }; Returns: {
              "accepted_at": string,"created_at": string,"email": string,"expires_at": string,"id": string,"invited_by": string,"revoked_at": string,"role": string,"sent_at": string,"state": string,"tenant_id": string
            }[]
                           },
"admin_list_tenants":
{ Args: { "p_admin_user_id": string,"p_billing"?: string,"p_limit"?: number,"p_offset"?: number,"p_search"?: string,"p_status"?: string }; Returns: {
              "billing_anchor_day": number,"billing_days": number,"billing_period": string,"billing_state": string,"complimentary": boolean,"created_at": string,"currency": string,"currency_symbol": string,"deactivated_at": string,"decimal_separator": string,"id": string,"is_demo": boolean,"name": string,"next_billing_on": string,"owner_state": string,"plan_code": string,"slug": string,"symbol_position": string,"symbol_space": boolean,"thousands_separator": string,"timezone": string,"total_count": number
            }[]
                           },
"admin_mark_tenant_paid":
{ Args: { "p_admin_user_id": string,"p_expected_next_billing_on": string,"p_tenant_id": string }; Returns: {
              "billing_anchor_day": number,"billing_period": string,"complimentary": boolean,"next_billing_on": string
            }[]
                           },
"admin_plan_usage":
{ Args: { "p_admin_user_id": string,"p_tenant_id": string }; Returns: {
              "area_count": number,"is_current": boolean,"max_areas": number,"max_staff": number,"plan_code": string,"plan_name": string,"sort_order": number,"staff_count": number
            }[]
                           },
"admin_reissue_invite":
{ Args: { "p_admin_user_id": string,"p_invite_id": string }; Returns: {
              "accepted_at": string | null,
"created_at": string,
"email": string,
"expires_at": string | null,
"id": string,
"invited_by": string | null,
"revoked_at": string | null,
"role": string,
"sent_at": string | null,
"tenant_id": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "tenant_invites"
        isOneToOne: true
        isSetofReturn: false
      } },
"admin_revoke_invite":
{ Args: { "p_admin_user_id": string,"p_invite_id": string }; Returns: {
              "accepted_at": string | null,
"created_at": string,
"email": string,
"expires_at": string | null,
"id": string,
"invited_by": string | null,
"revoked_at": string | null,
"role": string,
"sent_at": string | null,
"tenant_id": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "tenant_invites"
        isOneToOne: true
        isSetofReturn: false
      } },
"admin_send_invite":
{ Args: { "p_admin_user_id": string,"p_invite_id": string }; Returns: {
              "email": string,"expires_at": string,"id": string,"sent_at": string,"tenant_name": string,"tenant_slug": string
            }[]
                           },
"admin_set_tenant_active":
{ Args: { "p_active": boolean,"p_admin_user_id": string,"p_reason"?: string,"p_tenant_id": string }; Returns: string
                           },
"admin_set_tenant_billing":
{ Args: { "p_admin_user_id": string,"p_billing_period": string,"p_complimentary": boolean,"p_next_billing_on": string,"p_tenant_id": string }; Returns: {
              "billing_anchor_day": number,"billing_period": string,"complimentary": boolean,"next_billing_on": string
            }[]
                           },
"admin_set_tenant_plan":
{ Args: { "p_admin_user_id": string,"p_plan_code": string,"p_tenant_id": string }; Returns: string
                           },
"admin_tenant_audit":
{ Args: { "p_admin_user_id": string,"p_tenant_id": string }; Returns: {
              "action": string,"admin_user_id": string,"at": string,"details": Json,"id": string,"tenant_id": string
            }[]
                           },
"admin_tenant_deactivation_impact":
{ Args: { "p_admin_user_id": string,"p_tenant_id": string }; Returns: {
              "active_staff": number,"open_orders": number,"upcoming_bookings": number,"waiting_queue": number
            }[]
                           },
"admin_update_tenant":
{ Args: { "p_admin_user_id": string,"p_country"?: string,"p_name": string,"p_tenant_id": string,"p_timezone": string }; Returns: {
              "address": string | null,
"billing_anchor_day": number | null,
"billing_period": string | null,
"complimentary": boolean,
"country": string,
"created_at": string,
"currency": string,
"currency_symbol": string,
"deactivated_at": string | null,
"decimal_separator": string,
"description": string | null,
"id": string,
"is_demo": boolean,
"name": string,
"next_billing_on": string | null,
"og_image_url": string | null,
"phone": string | null,
"plan_code": string,
"slug": string,
"symbol_position": string,
"symbol_space": boolean,
"thousands_separator": string,
"timezone": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "tenants"
        isOneToOne: true
        isSetofReturn: false
      } },
"admin_usage":
{ Args: { "p_admin_user_id": string,"p_days": number,"p_tenant_id"?: string }; Returns: {
              "active": boolean,"active_staff": number,"billing_state": string,"complimentary": boolean,"created_at": string,"is_demo": boolean,"last_activity_at": string,"max_staff": number,"menu_items": number,"name": string,"orders": number,"outbox_by_status": Json,"outbox_messages": number,"plan_code": string,"queue_joins": number,"reservations": number,"revenue": Json,"slug": string,"tables": number,"tenant_id": string
            }[]
                           },
"admin_usage_history":
{ Args: { "p_admin_user_id": string,"p_months": number }; Returns: {
              "month": string,"orders": number,"outbox_messages": number,"queue_joins": number,"reservations": number,"restaurants": number,"revenue": Json
            }[]
                           },
"demo_create_or_reset":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"demo_guest_table":
{ Args: { "p_slug": string }; Returns: {
              "table_label": string,"token": string
            }[]
                           },
"e2e_drop_tenant":
{ Args: { "p_slug": string }; Returns: undefined
                           },
"e2e_queue_cleanup":
{ Args: { "p_slug": string }; Returns: (string)[]
                           },
"e2e_queue_hours":
{ Args: { "p_open": boolean }; Returns: undefined
                           },
"e2e_queue_insert":
{ Args: { "p_name": string,"p_party": number,"p_phone": string,"p_slug": string,"p_status": string,"p_table_label"?: string,"p_token": string }; Returns: string
                           },
"e2e_res_cleanup":
{ Args: { "p_slug": string }; Returns: (string)[]
                           },
"e2e_res_insert":
{ Args: { "p_channel": string,"p_email": string,"p_minutes"?: number,"p_name": string,"p_party": number,"p_phone": string,"p_slug": string,"p_starts_at": string,"p_status": string,"p_table_label": string,"p_token": string }; Returns: string
                           },
"e2e_staff_sends":
{ Args: { "p_invite_id"?: string,"p_n": number,"p_slug": string }; Returns: undefined
                           },
"e2e_staff_tenant":
{ Args: { "p_members": Json,"p_plan": string,"p_slug": string }; Returns: Json
                           },
"guest_request_cancel":
{ Args: { "p_request_id": string,"p_secret": string,"p_slug": string,"p_token": string }; Returns: {
              "request_id": string,"status": string
            }[]
                           },
"guest_request_create":
{ Args: { "p_extras"?: (string)[],"p_kind": string,"p_payment"?: string,"p_separate"?: boolean,"p_slug": string,"p_token": string }; Returns: {
              "extras": (string)[],"kind": string,"payment": string,"request_id": string,"secret": string,"separate": boolean,"status": string
            }[]
                           },
"guest_request_status":
{ Args: { "p_slug": string,"p_token": string }; Returns: {
              "accepting": boolean,"feature_enabled": boolean,"requests": Json,"restaurant_name": string,"table_label": string
            }[]
                           },
"is_platform_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"manage_activity_actors":
{ Args: { "p_tenant_id": string }; Returns: Json
                           },
"manage_activity_feed":
{ Args: { "p_actor_user_id"?: string,"p_cursor_at"?: string,"p_cursor_id"?: string,"p_cursor_source"?: string,"p_from"?: string,"p_groups"?: (string)[],"p_order_number"?: number,"p_table_id"?: string,"p_tenant_id": string,"p_to"?: string }; Returns: Json
                           },
"manage_close_my_sessions":
{ Args: { "p_all"?: boolean }; Returns: undefined
                           },
"manage_close_session":
{ Args: { "p_tenant_id": string }; Returns: undefined
                           },
"manage_delete_area":
{ Args: { "p_area_id": string,"p_tenant_id": string }; Returns: string
                           },
"manage_delete_category":
{ Args: { "p_category_id": string,"p_tenant_id": string }; Returns: string
                           },
"manage_delete_item":
{ Args: { "p_item_id": string,"p_tenant_id": string }; Returns: string
                           },
"manage_delete_map_element":
{ Args: { "p_element_id": string,"p_tenant_id": string }; Returns: string
                           },
"manage_delete_table":
{ Args: { "p_table_id": string,"p_tenant_id": string }; Returns: string
                           },
"manage_get_profile":
{ Args: { "p_tenant_id": string }; Returns: Database["public"]['CompositeTypes']["manage_profile_view"]
                          SetofOptions: {
        from: "*"
        to: "manage_profile_view"
        isOneToOne: true
        isSetofReturn: false
      } },
"manage_get_public_page_menu":
{ Args: { "p_tenant_id": string }; Returns: Json
                           },
"manage_invite_staff":
{ Args: { "p_email": string,"p_role": string,"p_tenant_id": string }; Returns: {
              "email": string,"expires_at": string,"invite_id": string,"role": string,"sent_at": string,"tenant_name": string,"tenant_slug": string
            }[]
                           },
"manage_leave_session":
{ Args: { "p_tenant_id": string }; Returns: undefined
                           },
"manage_list_staff":
{ Args: { "p_tenant_id": string }; Returns: {
              "active": boolean,"display_name": string,"email": string,"is_self": boolean,"joined_at": string,"last_seen_at": string,"member_id": string,"role": string,"user_id": string
            }[]
                           },
"manage_list_staff_invites":
{ Args: { "p_tenant_id": string }; Returns: {
              "created_at": string,"email": string,"expires_at": string,"invite_id": string,"role": string,"sent_at": string,"state": string
            }[]
                           },
"manage_move_area":
{ Args: { "p_area_id": string,"p_tenant_id": string,"p_to_index": number }; Returns: {
              "created_at": string,
"grid_height": number,
"grid_width": number,
"id": string,
"name": string,
"sort_order": number,
"tenant_id": string,
"updated_at": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "areas"
        isOneToOne: false
        isSetofReturn: true
      } },
"manage_move_category":
{ Args: { "p_category_id": string,"p_tenant_id": string,"p_to_index": number }; Returns: {
              "created_at": string,
"id": string,
"name": string,
"sort_order": number,
"station": string,
"tenant_id": string,
"updated_at": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "menu_categories"
        isOneToOne: false
        isSetofReturn: true
      } },
"manage_move_item":
{ Args: { "p_item_id": string,"p_tenant_id": string,"p_to_index": number }; Returns: {
              "allergens": (string)[],
"archived_at": string | null,
"available": boolean,
"category_id": string,
"created_at": string,
"currency": string,
"description": string | null,
"dietary": (string)[],
"featured": boolean,
"id": string,
"name": string,
"price_minor": number,
"sort_order": number,
"tenant_id": string,
"updated_at": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "menu_items"
        isOneToOne: false
        isSetofReturn: true
      } },
"manage_move_map_element":
{ Args: { "p_area_id"?: string,"p_element_id": string,"p_pos_x": number,"p_pos_y": number,"p_tenant_id": string,"p_version": string }; Returns: {
              "area_id": string,
"created_at": string,
"height": number,
"id": string,
"kind": string,
"label": string | null,
"pos_x": number,
"pos_y": number,
"tenant_id": string,
"updated_at": string,
"width": number
            }
                          SetofOptions: {
        from: "*"
        to: "map_elements"
        isOneToOne: true
        isSetofReturn: false
      } },
"manage_move_table":
{ Args: { "p_area_id"?: string,"p_pos_x": number,"p_pos_y": number,"p_table_id": string,"p_tenant_id": string,"p_version": string }; Returns: {
              "archived_at": string | null,
"area_id": string | null,
"created_at": string,
"height": number,
"id": string,
"label": string,
"pos_x": number,
"pos_y": number,
"seats": number,
"shape": string,
"tenant_id": string,
"updated_at": string,
"width": number
            }
                          SetofOptions: {
        from: "*"
        to: "dining_tables"
        isOneToOne: true
        isSetofReturn: false
      } },
"manage_open_session":
{ Args: { "p_password": string,"p_tenant_id": string }; Returns: boolean
                           },
"manage_order_timeline":
{ Args: { "p_order_id": string,"p_tenant_id": string }; Returns: Json
                           },
"manage_publish_public_page_menu":
{ Args: { "p_item_ids": (string)[],"p_shown": boolean,"p_tenant_id": string,"p_title": string }; Returns: Json
                           },
"manage_remove_member":
{ Args: { "p_member_id": string,"p_tenant_id": string }; Returns: undefined
                           },
"manage_replace_hours":
{ Args: { "p_rows": Json,"p_tenant_id": string }; Returns: {
              "closes_at": string,
"created_at": string,
"id": string,
"opens_at": string,
"tenant_id": string,
"updated_at": string,
"weekday": number
            }[]
                          SetofOptions: {
        from: "*"
        to: "opening_hours"
        isOneToOne: false
        isSetofReturn: true
      } },
"manage_replace_table_code":
{ Args: { "p_table_id": string,"p_tenant_id": string }; Returns: {
              "replaced_at": string,"table_id": string,"token": string
            }[]
                           },
"manage_resend_invite":
{ Args: { "p_invite_id": string,"p_tenant_id": string }; Returns: {
              "email": string,"expires_at": string,"invite_id": string,"role": string,"sent_at": string,"tenant_name": string,"tenant_slug": string
            }[]
                           },
"manage_revoke_invite":
{ Args: { "p_invite_id": string,"p_tenant_id": string }; Returns: undefined
                           },
"manage_set_item_featured":
{ Args: { "p_featured": boolean,"p_item_id": string,"p_tenant_id": string }; Returns: {
              "allergens": (string)[],
"archived_at": string | null,
"available": boolean,
"category_id": string,
"created_at": string,
"currency": string,
"description": string | null,
"dietary": (string)[],
"featured": boolean,
"id": string,
"name": string,
"price_minor": number,
"sort_order": number,
"tenant_id": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "menu_items"
        isOneToOne: true
        isSetofReturn: false
      } },
"manage_set_member_active":
{ Args: { "p_active": boolean,"p_member_id": string,"p_tenant_id": string }; Returns: {
              "active": boolean,
"created_at": string,
"display_name": string,
"id": string,
"last_seen_at": string | null,
"role": Database["public"]['Enums']["tenant_role"],
"tenant_id": string,
"updated_at": string,
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "tenant_members"
        isOneToOne: true
        isSetofReturn: false
      } },
"manage_set_member_name":
{ Args: { "p_member_id": string,"p_name": string,"p_tenant_id": string }; Returns: {
              "active": boolean,
"created_at": string,
"display_name": string,
"id": string,
"last_seen_at": string | null,
"role": Database["public"]['Enums']["tenant_role"],
"tenant_id": string,
"updated_at": string,
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "tenant_members"
        isOneToOne: true
        isSetofReturn: false
      } },
"manage_set_member_role":
{ Args: { "p_member_id": string,"p_role": string,"p_tenant_id": string }; Returns: {
              "active": boolean,
"created_at": string,
"display_name": string,
"id": string,
"last_seen_at": string | null,
"role": Database["public"]['Enums']["tenant_role"],
"tenant_id": string,
"updated_at": string,
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "tenant_members"
        isOneToOne: true
        isSetofReturn: false
      } },
"manage_staff_summary":
{ Args: { "p_tenant_id": string }; Returns: {
              "active_members": number,"invitable_roles": (string)[],"is_demo": boolean,"max_staff": number,"open_invites": number,"plan_code": string
            }[]
                           },
"manage_table_codes":
{ Args: { "p_tenant_id": string }; Returns: {
              "area_id": string,"area_name": string,"area_sort_order": number,"created_at": string,"label": string,"replaced_at": string,"table_id": string,"token": string
            }[]
                           },
"manage_touch_session":
{ Args: { "p_tenant_id": string }; Returns: boolean
                           },
"manage_update_profile":
{ Args: { "p_address": string,"p_country"?: string,"p_description": string,"p_name": string,"p_phone": string,"p_tenant_id": string,"p_timezone"?: string }; Returns: Database["public"]['CompositeTypes']["manage_profile"]
                          SetofOptions: {
        from: "*"
        to: "manage_profile"
        isOneToOne: true
        isSetofReturn: false
      } },
"manage_upsert_area":
{ Args: { "p_area_id": string,"p_grid_height": number,"p_grid_width": number,"p_name": string,"p_tenant_id": string,"p_version": string }; Returns: {
              "created_at": string,
"grid_height": number,
"grid_width": number,
"id": string,
"name": string,
"sort_order": number,
"tenant_id": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "areas"
        isOneToOne: true
        isSetofReturn: false
      } },
"manage_upsert_category":
{ Args: { "p_category_id": string,"p_name": string,"p_station": string,"p_tenant_id": string }; Returns: {
              "created_at": string,
"id": string,
"name": string,
"sort_order": number,
"station": string,
"tenant_id": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "menu_categories"
        isOneToOne: true
        isSetofReturn: false
      } },
"manage_upsert_item":
{ Args: { "p_allergens": (string)[],"p_available": boolean,"p_category_id": string,"p_description": string,"p_dietary": (string)[],"p_featured": boolean,"p_item_id": string,"p_name": string,"p_price_minor": number,"p_tenant_id": string }; Returns: {
              "allergens": (string)[],
"archived_at": string | null,
"available": boolean,
"category_id": string,
"created_at": string,
"currency": string,
"description": string | null,
"dietary": (string)[],
"featured": boolean,
"id": string,
"name": string,
"price_minor": number,
"sort_order": number,
"tenant_id": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "menu_items"
        isOneToOne: true
        isSetofReturn: false
      } },
"manage_upsert_map_element":
{ Args: { "p_area_id": string,"p_element_id": string,"p_height": number,"p_kind": string,"p_label": string,"p_pos_x": number,"p_pos_y": number,"p_tenant_id": string,"p_version": string,"p_width": number }; Returns: {
              "area_id": string,
"created_at": string,
"height": number,
"id": string,
"kind": string,
"label": string | null,
"pos_x": number,
"pos_y": number,
"tenant_id": string,
"updated_at": string,
"width": number
            }
                          SetofOptions: {
        from: "*"
        to: "map_elements"
        isOneToOne: true
        isSetofReturn: false
      } },
"manage_upsert_table":
{ Args: { "p_area_id": string,"p_height": number,"p_label": string,"p_pos_x": number,"p_pos_y": number,"p_seats": number,"p_shape": string,"p_table_id": string,"p_tenant_id": string,"p_version": string,"p_width": number }; Returns: {
              "archived_at": string | null,
"area_id": string | null,
"created_at": string,
"height": number,
"id": string,
"label": string,
"pos_x": number,
"pos_y": number,
"seats": number,
"shape": string,
"tenant_id": string,
"updated_at": string,
"width": number
            }
                          SetofOptions: {
        from: "*"
        to: "dining_tables"
        isOneToOne: true
        isSetofReturn: false
      } },
"member_context":
{ Args: { "p_tenant_id": string }; Returns: {
              "display_name": string,"features": (string)[],"plan_code": string,"role": Database["public"]['Enums']["tenant_role"]
            }[]
                           },
"my_has_password":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"my_membership_off":
{ Args: { "p_tenant_id": string }; Returns: boolean
                           },
"my_open_invites":
{ Args: Record<PropertyKey, never>; Returns: {
              "expires_at": string,"id": string,"tenant_name": string,"tenant_slug": string
            }[]
                           },
"notify_demo_plan":
{ Args: { "p_tenant_id": string }; Returns: undefined
                           },
"pos_add_line":
{ Args: { "p_client_key": string,"p_menu_item_id": string,"p_note": string,"p_order_id": string,"p_quantity": number,"p_tenant_id": string }; Returns: {
              "bumped_at": string | null,
"client_key": string,
"created_at": string,
"currency": string,
"id": string,
"menu_item_id": string | null,
"name": string,
"note": string | null,
"order_id": string,
"quantity": number,
"ready_at": string | null,
"send_batch": number | null,
"sent_at": string | null,
"served_at": string | null,
"station": string,
"status": string,
"tenant_id": string,
"unit_price_minor": number,
"updated_at": string,
"void_reason": string | null,
"voided_at": string | null,
"voided_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "order_lines"
        isOneToOne: true
        isSetofReturn: false
      } },
"pos_bump_ticket":
{ Args: { "p_order_id": string,"p_send_batch": number,"p_station": string,"p_tenant_id": string }; Returns: {
              "bumped_at": string | null,
"client_key": string,
"created_at": string,
"currency": string,
"id": string,
"menu_item_id": string | null,
"name": string,
"note": string | null,
"order_id": string,
"quantity": number,
"ready_at": string | null,
"send_batch": number | null,
"sent_at": string | null,
"served_at": string | null,
"station": string,
"status": string,
"tenant_id": string,
"unit_price_minor": number,
"updated_at": string,
"void_reason": string | null,
"voided_at": string | null,
"voided_by": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "order_lines"
        isOneToOne: false
        isSetofReturn: true
      } },
"pos_cancel_order":
{ Args: { "p_expected_version": number,"p_order_id": string,"p_tenant_id": string }; Returns: {
              "bill_requested_at": string | null,
"client_key": string | null,
"closed_at": string | null,
"created_at": string,
"guest_count": number,
"id": string,
"number": number,
"opened_at": string,
"opened_by": string,
"split_base_minor": number | null,
"split_parts": number | null,
"split_seq": number,
"status": string,
"table_id": string,
"tenant_id": string,
"updated_at": string,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"pos_clear_split":
{ Args: { "p_expected_version": number,"p_order_id": string,"p_tenant_id": string }; Returns: {
              "bill_requested_at": string | null,
"client_key": string | null,
"closed_at": string | null,
"created_at": string,
"guest_count": number,
"id": string,
"number": number,
"opened_at": string,
"opened_by": string,
"split_base_minor": number | null,
"split_parts": number | null,
"split_seq": number,
"status": string,
"table_id": string,
"tenant_id": string,
"updated_at": string,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"pos_close_order":
{ Args: { "p_expected_version": number,"p_order_id": string,"p_tenant_id": string }; Returns: {
              "bill_requested_at": string | null,
"client_key": string | null,
"closed_at": string | null,
"created_at": string,
"guest_count": number,
"id": string,
"number": number,
"opened_at": string,
"opened_by": string,
"split_base_minor": number | null,
"split_parts": number | null,
"split_seq": number,
"status": string,
"table_id": string,
"tenant_id": string,
"updated_at": string,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"pos_edit_line":
{ Args: { "p_line_id": string,"p_note": string,"p_quantity": number,"p_tenant_id": string }; Returns: {
              "bumped_at": string | null,
"client_key": string,
"created_at": string,
"currency": string,
"id": string,
"menu_item_id": string | null,
"name": string,
"note": string | null,
"order_id": string,
"quantity": number,
"ready_at": string | null,
"send_batch": number | null,
"sent_at": string | null,
"served_at": string | null,
"station": string,
"status": string,
"tenant_id": string,
"unit_price_minor": number,
"updated_at": string,
"void_reason": string | null,
"voided_at": string | null,
"voided_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "order_lines"
        isOneToOne: true
        isSetofReturn: false
      } },
"pos_open_order":
{ Args: { "p_client_key"?: string,"p_guest_count"?: number,"p_table_id": string,"p_tenant_id": string }; Returns: {
              "bill_requested_at": string | null,
"client_key": string | null,
"closed_at": string | null,
"created_at": string,
"guest_count": number,
"id": string,
"number": number,
"opened_at": string,
"opened_by": string,
"split_base_minor": number | null,
"split_parts": number | null,
"split_seq": number,
"status": string,
"table_id": string,
"tenant_id": string,
"updated_at": string,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"pos_record_payment":
{ Args: { "p_amount_minor"?: number,"p_client_key": string,"p_kind": string,"p_lines"?: Json,"p_method": string,"p_order_id": string,"p_split_part"?: number,"p_split_seq"?: number,"p_tenant_id": string,"p_tip_minor": number }; Returns: {
              "amount_minor": number,
"client_key": string,
"created_at": string,
"created_by": string,
"id": string,
"kind": string,
"method": string,
"order_id": string,
"split_part": number | null,
"split_seq": number | null,
"tenant_id": string,
"tip_minor": number,
"updated_at": string,
"void_reason": string | null,
"voided_at": string | null,
"voided_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "payments"
        isOneToOne: true
        isSetofReturn: false
      } },
"pos_remove_line":
{ Args: { "p_line_id": string,"p_tenant_id": string }; Returns: {
              "bumped_at": string | null,
"client_key": string,
"created_at": string,
"currency": string,
"id": string,
"menu_item_id": string | null,
"name": string,
"note": string | null,
"order_id": string,
"quantity": number,
"ready_at": string | null,
"send_batch": number | null,
"sent_at": string | null,
"served_at": string | null,
"station": string,
"status": string,
"tenant_id": string,
"unit_price_minor": number,
"updated_at": string,
"void_reason": string | null,
"voided_at": string | null,
"voided_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "order_lines"
        isOneToOne: true
        isSetofReturn: false
      } },
"pos_send_order":
{ Args: { "p_expected_version": number,"p_order_id": string,"p_tenant_id": string }; Returns: {
              "bill_requested_at": string | null,
"client_key": string | null,
"closed_at": string | null,
"created_at": string,
"guest_count": number,
"id": string,
"number": number,
"opened_at": string,
"opened_by": string,
"split_base_minor": number | null,
"split_parts": number | null,
"split_seq": number,
"status": string,
"table_id": string,
"tenant_id": string,
"updated_at": string,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"pos_set_bill_requested":
{ Args: { "p_expected_version": number,"p_order_id": string,"p_requested": boolean,"p_tenant_id": string }; Returns: {
              "bill_requested_at": string | null,
"client_key": string | null,
"closed_at": string | null,
"created_at": string,
"guest_count": number,
"id": string,
"number": number,
"opened_at": string,
"opened_by": string,
"split_base_minor": number | null,
"split_parts": number | null,
"split_seq": number,
"status": string,
"table_id": string,
"tenant_id": string,
"updated_at": string,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"pos_set_guest_count":
{ Args: { "p_expected_version": number,"p_guest_count": number,"p_order_id": string,"p_tenant_id": string }; Returns: {
              "bill_requested_at": string | null,
"client_key": string | null,
"closed_at": string | null,
"created_at": string,
"guest_count": number,
"id": string,
"number": number,
"opened_at": string,
"opened_by": string,
"split_base_minor": number | null,
"split_parts": number | null,
"split_seq": number,
"status": string,
"table_id": string,
"tenant_id": string,
"updated_at": string,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"pos_set_line_status":
{ Args: { "p_line_id": string,"p_status": string,"p_tenant_id": string }; Returns: {
              "bumped_at": string | null,
"client_key": string,
"created_at": string,
"currency": string,
"id": string,
"menu_item_id": string | null,
"name": string,
"note": string | null,
"order_id": string,
"quantity": number,
"ready_at": string | null,
"send_batch": number | null,
"sent_at": string | null,
"served_at": string | null,
"station": string,
"status": string,
"tenant_id": string,
"unit_price_minor": number,
"updated_at": string,
"void_reason": string | null,
"voided_at": string | null,
"voided_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "order_lines"
        isOneToOne: true
        isSetofReturn: false
      } },
"pos_set_split":
{ Args: { "p_expected_version": number,"p_order_id": string,"p_parts": number,"p_tenant_id": string }; Returns: {
              "bill_requested_at": string | null,
"client_key": string | null,
"closed_at": string | null,
"created_at": string,
"guest_count": number,
"id": string,
"number": number,
"opened_at": string,
"opened_by": string,
"split_base_minor": number | null,
"split_parts": number | null,
"split_seq": number,
"status": string,
"table_id": string,
"tenant_id": string,
"updated_at": string,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"pos_set_ticket_status":
{ Args: { "p_order_id": string,"p_send_batch": number,"p_station": string,"p_status": string,"p_tenant_id": string }; Returns: {
              "bumped_at": string | null,
"client_key": string,
"created_at": string,
"currency": string,
"id": string,
"menu_item_id": string | null,
"name": string,
"note": string | null,
"order_id": string,
"quantity": number,
"ready_at": string | null,
"send_batch": number | null,
"sent_at": string | null,
"served_at": string | null,
"station": string,
"status": string,
"tenant_id": string,
"unit_price_minor": number,
"updated_at": string,
"void_reason": string | null,
"voided_at": string | null,
"voided_by": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "order_lines"
        isOneToOne: false
        isSetofReturn: true
      } },
"pos_unbump_ticket":
{ Args: { "p_order_id": string,"p_send_batch": number,"p_station": string,"p_tenant_id": string }; Returns: {
              "bumped_at": string | null,
"client_key": string,
"created_at": string,
"currency": string,
"id": string,
"menu_item_id": string | null,
"name": string,
"note": string | null,
"order_id": string,
"quantity": number,
"ready_at": string | null,
"send_batch": number | null,
"sent_at": string | null,
"served_at": string | null,
"station": string,
"status": string,
"tenant_id": string,
"unit_price_minor": number,
"updated_at": string,
"void_reason": string | null,
"voided_at": string | null,
"voided_by": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "order_lines"
        isOneToOne: false
        isSetofReturn: true
      } },
"pos_void_line":
{ Args: { "p_line_id": string,"p_reason": string,"p_tenant_id": string }; Returns: {
              "bumped_at": string | null,
"client_key": string,
"created_at": string,
"currency": string,
"id": string,
"menu_item_id": string | null,
"name": string,
"note": string | null,
"order_id": string,
"quantity": number,
"ready_at": string | null,
"send_batch": number | null,
"sent_at": string | null,
"served_at": string | null,
"station": string,
"status": string,
"tenant_id": string,
"unit_price_minor": number,
"updated_at": string,
"void_reason": string | null,
"voided_at": string | null,
"voided_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "order_lines"
        isOneToOne: true
        isSetofReturn: false
      } },
"pos_void_payment":
{ Args: { "p_payment_id": string,"p_reason": string,"p_tenant_id": string }; Returns: {
              "amount_minor": number,
"client_key": string,
"created_at": string,
"created_by": string,
"id": string,
"kind": string,
"method": string,
"order_id": string,
"split_part": number | null,
"split_seq": number | null,
"tenant_id": string,
"tip_minor": number,
"updated_at": string,
"void_reason": string | null,
"voided_at": string | null,
"voided_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "payments"
        isOneToOne: true
        isSetofReturn: false
      } },
"public_page_menu_section":
{ Args: { "p_tenant_id": string }; Returns: Json
                           },
"queue_add_walk_in":
{ Args: { "p_area_id"?: string,"p_name": string,"p_party": number,"p_phone"?: string,"p_tenant_id": string }; Returns: Database["public"]['CompositeTypes']["queue_add_result"]
                          SetofOptions: {
        from: "*"
        to: "queue_add_result"
        isOneToOne: true
        isSetofReturn: false
      } },
"queue_areas":
{ Args: { "p_slug": string }; Returns: {
              "id": string,"name": string
            }[]
                           },
"queue_call":
{ Args: { "p_entry_id": string,"p_table_id"?: string,"p_tenant_id": string }; Returns: Database["public"]['CompositeTypes']["queue_write_result"]
                          SetofOptions: {
        from: "*"
        to: "queue_write_result"
        isOneToOne: true
        isSetofReturn: false
      } },
"queue_clear_push_subscription":
{ Args: { "p_entry_id": string }; Returns: undefined
                           },
"queue_eta_inputs":
{ Args: { "p_slug": string }; Returns: {
              "avg_turn_minutes": number,"entries": Json,"server_now": string,"tables": Json
            }[]
                           },
"queue_free_tables":
{ Args: { "p_party": number,"p_tenant_id": string }; Returns: {
              "area_id": string,"label": string,"reserved_at": string,"seats": number,"table_id": string
            }[]
                           },
"queue_get_settings":
{ Args: { "p_tenant_id": string }; Returns: {
              "accepting": boolean,
"avg_turn_minutes": number,
"call_timeout_minutes": number,
"created_at": string,
"max_party": number,
"max_waiting": number,
"tenant_id": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "queue_settings"
        isOneToOne: true
        isSetofReturn: false
      } },
"queue_join":
{ Args: { "p_area_id"?: string,"p_name": string,"p_party": number,"p_phone"?: string,"p_slug": string }; Returns: {
              "joined_at": string,"status": string,"token": string
            }[]
                           },
"queue_leave":
{ Args: { "p_slug": string,"p_token": string }; Returns: string
                           },
"queue_live":
{ Args: { "p_slug": string,"p_token": string }; Returns: {
              "groups_ahead": number,"joined_at": string,"name": string,"party": number,"queue_position": number,"restaurant_name": string,"restaurant_phone": string,"status": string,"table_label": string
            }[]
                           },
"queue_move":
{ Args: { "p_direction": string,"p_entry_id": string,"p_tenant_id": string }; Returns: Database["public"]['CompositeTypes']["queue_write_result"]
                          SetofOptions: {
        from: "*"
        to: "queue_write_result"
        isOneToOne: true
        isSetofReturn: false
      } },
"queue_no_show":
{ Args: { "p_confirmed"?: boolean,"p_entry_id": string,"p_tenant_id": string }; Returns: Database["public"]['CompositeTypes']["queue_write_result"]
                          SetofOptions: {
        from: "*"
        to: "queue_write_result"
        isOneToOne: true
        isSetofReturn: false
      } },
"queue_remove":
{ Args: { "p_entry_id": string,"p_reason": string,"p_tenant_id": string }; Returns: Database["public"]['CompositeTypes']["queue_write_result"]
                          SetofOptions: {
        from: "*"
        to: "queue_write_result"
        isOneToOne: true
        isSetofReturn: false
      } },
"queue_screen":
{ Args: { "p_slug": string }; Returns: {
              "first_name": string,"kind": string,"party": number,"queue_position": number,"table_label": string
            }[]
                           },
"queue_seat":
{ Args: { "p_entry_id": string,"p_table_id": string,"p_tenant_id": string }; Returns: Database["public"]['CompositeTypes']["queue_write_result"]
                          SetofOptions: {
        from: "*"
        to: "queue_write_result"
        isOneToOne: true
        isSetofReturn: false
      } },
"queue_staff_list":
{ Args: { "p_tenant_id": string }; Returns: {
              "area_id": string,"called_at": string,"id": string,"joined_at": string,"name": string,"party": number,"phone": string,"rank": number,"sort_key": number,"source": string,"status": string,"table_id": string,"table_label": string
            }[]
                           },
"queue_status":
{ Args: { "p_slug": string }; Returns: {
              "accepting": boolean,"groups": number,"max_party": number,"open_now": boolean
            }[]
                           },
"queue_subscribe_push":
{ Args: { "p_auth": string,"p_endpoint": string,"p_p256dh": string,"p_slug": string,"p_token": string }; Returns: undefined
                           },
"queue_update_settings":
{ Args: { "p_accepting": boolean,"p_avg_turn_minutes": number,"p_call_timeout_minutes": number,"p_max_party": number,"p_max_waiting": number,"p_tenant_id": string }; Returns: {
              "accepting": boolean,
"avg_turn_minutes": number,
"call_timeout_minutes": number,
"created_at": string,
"max_party": number,
"max_waiting": number,
"tenant_id": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "queue_settings"
        isOneToOne: true
        isSetofReturn: false
      } },
"rate_limit_take":
{ Args: { "p_bucket": string,"p_key_hash": string,"p_limit": number,"p_window_seconds": number }; Returns: {
              "allowed": boolean,"retry_after_seconds": number
            }[]
                           },
"requests_assign":
{ Args: { "p_assignee": string,"p_expected_version": number,"p_request_id": string,"p_tenant_id": string }; Returns: Database["public"]['CompositeTypes']["guest_request_view"]
                          SetofOptions: {
        from: "*"
        to: "guest_request_view"
        isOneToOne: true
        isSetofReturn: false
      } },
"requests_done":
{ Args: { "p_expected_version": number,"p_request_id": string,"p_tenant_id": string }; Returns: Database["public"]['CompositeTypes']["guest_request_view"]
                          SetofOptions: {
        from: "*"
        to: "guest_request_view"
        isOneToOne: true
        isSetofReturn: false
      } },
"requests_inbox":
{ Args: { "p_tenant_id": string }; Returns: Json
                           },
"requests_serve_ready":
{ Args: { "p_order_id": string,"p_tenant_id": string }; Returns: number
                           },
"requests_take":
{ Args: { "p_request_id": string,"p_tenant_id": string }; Returns: Database["public"]['CompositeTypes']["guest_request_view"]
                          SetofOptions: {
        from: "*"
        to: "guest_request_view"
        isOneToOne: true
        isSetofReturn: false
      } },
"reservation_arrived":
{ Args: { "p_id": string,"p_tenant_id": string }; Returns: Database["public"]['CompositeTypes']["reservation_write_result"]
                          SetofOptions: {
        from: "*"
        to: "reservation_write_result"
        isOneToOne: true
        isSetofReturn: false
      } },
"reservation_assign_table":
{ Args: { "p_id": string,"p_table_id": string,"p_tenant_id": string }; Returns: Database["public"]['CompositeTypes']["reservation_write_result"]
                          SetofOptions: {
        from: "*"
        to: "reservation_write_result"
        isOneToOne: true
        isSetofReturn: false
      } },
"reservation_availability":
{ Args: { "p_day": string,"p_party": number,"p_slug": string }; Returns: {
              "available": boolean,"local_time": string,"reason": string,"starts_at": string
            }[]
                           },
"reservation_cancel":
{ Args: { "p_id": string,"p_reason": string,"p_tenant_id": string }; Returns: Database["public"]['CompositeTypes']["reservation_write_result"]
                          SetofOptions: {
        from: "*"
        to: "reservation_write_result"
        isOneToOne: true
        isSetofReturn: false
      } },
"reservation_cancel_guest":
{ Args: { "p_slug": string,"p_token": string }; Returns: string
                           },
"reservation_change":
{ Args: { "p_id": string,"p_party"?: number,"p_starts_at"?: string,"p_tenant_id": string }; Returns: Database["public"]['CompositeTypes']["reservation_write_result"]
                          SetofOptions: {
        from: "*"
        to: "reservation_write_result"
        isOneToOne: true
        isSetofReturn: false
      } },
"reservation_confirm":
{ Args: { "p_id": string,"p_table_id"?: string,"p_tenant_id": string }; Returns: Database["public"]['CompositeTypes']["reservation_write_result"]
                          SetofOptions: {
        from: "*"
        to: "reservation_write_result"
        isOneToOne: true
        isSetofReturn: false
      } },
"reservation_create":
{ Args: { "p_channel": string,"p_email": string,"p_name": string,"p_note": string,"p_party": number,"p_phone": string,"p_starts_at": string,"p_table_id"?: string,"p_tenant_id": string }; Returns: Database["public"]['CompositeTypes']["reservation_write_result"]
                          SetofOptions: {
        from: "*"
        to: "reservation_write_result"
        isOneToOne: true
        isSetofReturn: false
      } },
"reservation_create_guest":
{ Args: { "p_channel": string,"p_email": string,"p_name": string,"p_note": string,"p_party": number,"p_phone": string,"p_slug": string,"p_starts_at": string }; Returns: {
              "notification_ids": (string)[],"starts_at": string,"status": string,"token": string
            }[]
                           },
"reservation_decline":
{ Args: { "p_id": string,"p_reason": string,"p_tenant_id": string }; Returns: Database["public"]['CompositeTypes']["reservation_write_result"]
                          SetofOptions: {
        from: "*"
        to: "reservation_write_result"
        isOneToOne: true
        isSetofReturn: false
      } },
"reservation_erase_guest":
{ Args: { "p_reservation_id": string,"p_tenant_id": string }; Returns: Database["public"]['CompositeTypes']["reservation_write_result"]
                          SetofOptions: {
        from: "*"
        to: "reservation_write_result"
        isOneToOne: true
        isSetofReturn: false
      } },
"reservation_free_tables":
{ Args: { "p_exclude_id"?: string,"p_party": number,"p_starts_at": string,"p_tenant_id": string }; Returns: {
              "label": string,"seats": number,"table_id": string
            }[]
                           },
"reservation_get_settings":
{ Args: { "p_tenant_id": string }; Returns: {
              "accepting": boolean,
"auto_confirm_max": number,
"created_at": string,
"duration": number,
"horizon_days": number,
"max_party": number,
"min_lead": number,
"tenant_id": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "reservation_settings"
        isOneToOne: true
        isSetofReturn: false
      } },
"reservation_lookup":
{ Args: { "p_slug": string,"p_token": string }; Returns: {
              "ends_at": string,"first_name": string,"party": number,"restaurant_name": string,"restaurant_phone": string,"starts_at": string,"status": string
            }[]
                           },
"reservation_no_show":
{ Args: { "p_id": string,"p_tenant_id": string }; Returns: Database["public"]['CompositeTypes']["reservation_write_result"]
                          SetofOptions: {
        from: "*"
        to: "reservation_write_result"
        isOneToOne: true
        isSetofReturn: false
      } },
"reservation_public_config":
{ Args: { "p_slug": string }; Returns: {
              "accepting": boolean,"biggest_table": number,"country": string,"duration": number,"horizon_days": number,"max_party": number
            }[]
                           },
"reservation_staff_availability":
{ Args: { "p_day": string,"p_exclude_id"?: string,"p_party": number,"p_tenant_id": string }; Returns: {
              "available": boolean,"local_time": string,"reason": string,"starts_at": string
            }[]
                           },
"reservation_update_settings":
{ Args: { "p_accepting": boolean,"p_auto_confirm_max": number,"p_duration": number,"p_horizon_days": number,"p_max_party": number,"p_min_lead": number,"p_tenant_id": string }; Returns: {
              "accepting": boolean,
"auto_confirm_max": number,
"created_at": string,
"duration": number,
"horizon_days": number,
"max_party": number,
"min_lead": number,
"tenant_id": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "reservation_settings"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_demo_plan":
{ Args: { "p_plan_code": string,"p_tenant_id": string }; Returns: string
                           },
"set_menu_item_available":
{ Args: { "p_available": boolean,"p_item_id": string }; Returns: {
              "allergens": (string)[],
"archived_at": string | null,
"available": boolean,
"category_id": string,
"created_at": string,
"currency": string,
"description": string | null,
"dietary": (string)[],
"featured": boolean,
"id": string,
"name": string,
"price_minor": number,
"sort_order": number,
"tenant_id": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "menu_items"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_tenant_currency":
{ Args: { "p_admin_user_id": string,"p_currency": string,"p_tenant_id": string }; Returns: {
              "currency": string,"currency_symbol": string,"decimal_separator": string,"symbol_position": string,"symbol_space": boolean,"thousands_separator": string
            }[]
                           },
"set_tenant_money_display":
{ Args: { "p_decimal_separator": string,"p_position": string,"p_space": boolean,"p_symbol": string,"p_tenant_id": string,"p_thousands_separator": string }; Returns: Database["public"]['CompositeTypes']["manage_money_display"]
                          SetofOptions: {
        from: "*"
        to: "manage_money_display"
        isOneToOne: true
        isSetofReturn: false
      } },
"stats_day":
{ Args: { "p_day": string,"p_tenant_id": string }; Returns: Json
                           },
"stats_range":
{ Args: { "p_from": string,"p_tenant_id": string,"p_to": string }; Returns: Json
                           },
"touch_member_seen":
{ Args: { "p_tenant_id": string }; Returns: undefined
                           },
"update_my_display_name":
{ Args: { "p_name": string,"p_tenant_id": string }; Returns: string
                           },
"verify_my_password":
{ Args: { "p": string }; Returns: boolean
                           }
          }
          Enums: {
            "tenant_role": "owner"|"manager"|"waiter"|"host"|"kitchen"
          }
          CompositeTypes: {
            "guest_request_view": {
                        "id": string | null,"tenant_id": string | null,"table_id": string | null,"order_id": string | null,"kind": string | null,"extras": (string)[] | null,"payment": string | null,"separate": boolean | null,"status": string | null,"taken_by": string | null,"assigned_to": string | null,"resolved_by": string | null,"created_at": string | null,"taken_at": string | null,"resolved_at": string | null,"version": number | null
                      },"manage_money_display": {
                        "currency": string | null,"currency_symbol": string | null,"symbol_position": string | null,"symbol_space": boolean | null,"decimal_separator": string | null,"thousands_separator": string | null
                      },"manage_profile": {
                        "id": string | null,"slug": string | null,"name": string | null,"description": string | null,"address": string | null,"phone": string | null,"timezone": string | null,"country": string | null
                      },"manage_profile_view": {
                        "id": string | null,"slug": string | null,"name": string | null,"description": string | null,"address": string | null,"phone": string | null,"timezone": string | null,"country": string | null,"is_demo": boolean | null
                      },"queue_add_result": {
                        "id": string | null,"status": string | null,"token": string | null
                      },"queue_write_result": {
                        "id": string | null,"status": string | null,"table_id": string | null,"notification_ids": (string)[] | null
                      },"reservation_write_result": {
                        "id": string | null,"status": string | null,"table_id": string | null,"starts_at": string | null,"notification_ids": (string)[] | null
                      }
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "tenant_role": ["owner", "manager", "waiter", "host", "kitchen"]
          }
        }
} as const
