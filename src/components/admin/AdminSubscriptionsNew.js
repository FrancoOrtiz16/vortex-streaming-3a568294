"use strict";
var __assign = (this && this.__assign) || function () {
    __assign = Object.assign || function(t) {
        for (var s, i = 1, n = arguments.length; i < n; i++) {
            s = arguments[i];
            for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p))
                t[p] = s[p];
        }
        return t;
    };
    return __assign.apply(this, arguments);
};
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g = Object.create((typeof Iterator === "function" ? Iterator : Object).prototype);
    return g.next = verb(0), g["throw"] = verb(1), g["return"] = verb(2), typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (g && (g = 0, op[0] && (_ = 0)), _) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
var __spreadArray = (this && this.__spreadArray) || function (to, from, pack) {
    if (pack || arguments.length === 2) for (var i = 0, l = from.length, ar; i < l; i++) {
        if (ar || !(i in from)) {
            if (!ar) ar = Array.prototype.slice.call(from, 0, i);
            ar[i] = from[i];
        }
    }
    return to.concat(ar || Array.prototype.slice.call(from));
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = AdminSubscriptionsNew;
var react_1 = require("react");
var lucide_react_1 = require("lucide-react");
var client_1 = require("@/integrations/supabase/client");
var sonner_1 = require("sonner");
var ReceiptImageViewer_1 = require("./ReceiptImageViewer");
var receiptPreviewUtils_1 = require("./receiptPreviewUtils");
var ManualSubscriptionModal_1 = require("./ManualSubscriptionModal");
var EditSubscriptionModal_1 = require("./EditSubscriptionModal");
var UserSubscriptionGroupComponent_1 = require("./UserSubscriptionGroupComponent");
var orderService_1 = require("@/services/orderService");
var subscriptionExcelExport_1 = require("@/lib/subscriptionExcelExport");
var trafficLightUtils_1 = require("@/lib/trafficLightUtils");
var useAuth_1 = require("@/hooks/useAuth");
/**
 * AdminSubscriptionsNew — Vista en tabla con filas independientes (Sandboxing).
 * Cada ServiceRow gestiona su propio estado. Si una fila falla, el resto sigue.
 * Características:
 * - Sincronización automática de órdenes a suscripciones
 * - Creación manual de suscripciones
 * - Semáforo automático por vencimiento
 */
function AdminSubscriptionsNew() {
    var _this = this;
    var _a = (0, react_1.useState)([]), rows = _a[0], setRows = _a[1];
    var _b = (0, react_1.useState)({}), highlightedRows = _b[0], setHighlightedRows = _b[1];
    var _c = (0, react_1.useState)(true), loading = _c[0], setLoading = _c[1];
    var _d = (0, react_1.useState)(''), search = _d[0], setSearch = _d[1];
    var _e = (0, react_1.useState)('all'), filter = _e[0], setFilter = _e[1];
    var _f = (0, react_1.useState)('all'), pendingRenewalScope = _f[0], setPendingRenewalScope = _f[1];
    var MANUAL_MODAL_KEY = 'admin_manual_subscription_modal_open_v1';
    var _g = (0, react_1.useState)(function () {
        if (typeof window === 'undefined')
            return false;
        return window.sessionStorage.getItem(MANUAL_MODAL_KEY) === 'true';
    }), showManualModal = _g[0], setShowManualModal = _g[1];
    var _h = (0, react_1.useState)([]), services = _h[0], setServices = _h[1];
    var _j = (0, react_1.useState)([]), providerCosts = _j[0], setProviderCosts = _j[1];
    var _k = (0, react_1.useState)([]), providerAccounts = _k[0], setProviderAccounts = _k[1];
    var _l = (0, react_1.useState)(false), syncing = _l[0], setSyncing = _l[1];
    var _m = (0, react_1.useState)(false), exportingExcel = _m[0], setExportingExcel = _m[1];
    var _o = (0, react_1.useState)(null), editingSubscription = _o[0], setEditingSubscription = _o[1];
    var _p = (0, react_1.useState)(false), receiptModalOpen = _p[0], setReceiptModalOpen = _p[1];
    var _q = (0, react_1.useState)(false), receiptModalLoading = _q[0], setReceiptModalLoading = _q[1];
    var _r = (0, react_1.useState)(null), selectedReceiptUrl = _r[0], setSelectedReceiptUrl = _r[1];
    var _s = (0, react_1.useState)(null), receiptModalError = _s[0], setReceiptModalError = _s[1];
    var _t = (0, react_1.useState)({}), receiptAvailableBySubscriptionId = _t[0], setReceiptAvailableBySubscriptionId = _t[1];
    var _u = (0, react_1.useState)({}), receiptAvailableByUserId = _u[0], setReceiptAvailableByUserId = _u[1];
    var _v = (0, react_1.useState)(''), receiptOwnerLabel = _v[0], setReceiptOwnerLabel = _v[1];
    var _w = (0, react_1.useState)({}), expandedUsers = _w[0], setExpandedUsers = _w[1];
    var _x = (0, react_1.useState)(null), fetchError = _x[0], setFetchError = _x[1];
    var isMountedRef = (0, react_1.useRef)(true);
    var profileCacheRef = (0, react_1.useRef)(new Map());
    var highlightTimerRef = (0, react_1.useRef)({});
    /**
     * Cargar los servicios disponibles para el selector
     */
    var fetchServices = function () { return __awaiter(_this, void 0, void 0, function () {
        var _a, data, error, err_1;
        return __generator(this, function (_b) {
            switch (_b.label) {
                case 0:
                    _b.trys.push([0, 2, , 3]);
                    return [4 /*yield*/, client_1.supabase
                            .from('services')
                            .select('id, name, price, plan_type')
                            .eq('is_available', true)
                            .order('name')];
                case 1:
                    _a = _b.sent(), data = _a.data, error = _a.error;
                    if (error)
                        throw error;
                    setServices(data || []);
                    return [3 /*break*/, 3];
                case 2:
                    err_1 = _b.sent();
                    console.error('[AdminSubscriptionsNew] Error fetching services:', err_1);
                    return [3 /*break*/, 3];
                case 3: return [2 /*return*/];
            }
        });
    }); };
    /**
     * Sincronizar órdenes completadas a suscripciones pendientes
     */
    var parseDurationDaysFromProductName = function (productName) {
        var durationMatch = productName.match(/(\d{1,3})\s*(?:dí?as|days|d)\b/i);
        if (durationMatch) {
            var parsed = Number(durationMatch[1]);
            if (!Number.isNaN(parsed) && parsed > 0)
                return parsed;
        }
        return 30;
    };
    var extractResellerPriceFromNotes = function (notes) {
        if (!notes)
            return null;
        var match = notes.match(/reseller_price:\s*([0-9]+(?:\.[0-9]+)?)/i);
        if (!match)
            return null;
        var parsed = Number(match[1]);
        return Number.isFinite(parsed) ? parsed : null;
    };
    var handleSyncOrders = function () { return __awaiter(_this, void 0, void 0, function () {
        var _a, data, error, orders, synced, failed, _i, orders_1, order, userId, resolvedUserId, _b, profile, profileError, cleanServiceName, _c, existingSubscriptions, subError, durationFromSubscription, durationDays, now, nextRenewal, resellerPrice, current, baseDate, effectiveBase, extensionDays, updatedRenewal, updateData, updateError, insertError, orderUpdateError, orderErr_1, err_2;
        var _d, _e, _f;
        return __generator(this, function (_g) {
            switch (_g.label) {
                case 0:
                    setSyncing(true);
                    _g.label = 1;
                case 1:
                    _g.trys.push([1, 16, 17, 18]);
                    return [4 /*yield*/, client_1.supabase
                            .from('orders')
                            .select('id, user_id, customer_email, product_name, total, notes, status, created_at')
                            .eq('status', 'pending')
                            .order('created_at', { ascending: false })
                            .limit(50)];
                case 2:
                    _a = _g.sent(), data = _a.data, error = _a.error;
                    if (error)
                        throw error;
                    orders = ((_d = data) !== null && _d !== void 0 ? _d : []);
                    if (orders.length === 0) {
                        sonner_1.toast.info('ℹ️ No hay órdenes pendientes para sincronizar');
                        return [2 /*return*/];
                    }
                    synced = 0;
                    failed = 0;
                    _i = 0, orders_1 = orders;
                    _g.label = 3;
                case 3:
                    if (!(_i < orders_1.length)) return [3 /*break*/, 15];
                    order = orders_1[_i];
                    _g.label = 4;
                case 4:
                    _g.trys.push([4, 13, , 14]);
                    userId = order.user_id || undefined;
                    resolvedUserId = userId;
                    if (!(!resolvedUserId && order.customer_email)) return [3 /*break*/, 6];
                    return [4 /*yield*/, client_1.supabase
                            .from('profiles')
                            .select('user_id')
                            .eq('email', order.customer_email)
                            .maybeSingle()];
                case 5:
                    _b = _g.sent(), profile = _b.data, profileError = _b.error;
                    if (profileError)
                        throw profileError;
                    if (profile === null || profile === void 0 ? void 0 : profile.user_id)
                        resolvedUserId = profile.user_id;
                    _g.label = 6;
                case 6:
                    if (!resolvedUserId) {
                        throw new Error('No se pudo enlazar la orden a un usuario registrado');
                    }
                    cleanServiceName = ((_e = order.product_name) === null || _e === void 0 ? void 0 : _e.replace(/\s*x\d+$/i, '').trim()) || order.product_name;
                    return [4 /*yield*/, client_1.supabase
                            .from('subscriptions')
                            .select('id, next_renewal, duration_days, status')
                            .eq('user_id', resolvedUserId)
                            .eq('status', 'active')
                            .ilike('service_name', "%".concat(cleanServiceName, "%"))
                            .order('created_at', { ascending: false })
                            .limit(1)];
                case 7:
                    _c = _g.sent(), existingSubscriptions = _c.data, subError = _c.error;
                    if (subError)
                        throw subError;
                    durationFromSubscription = (_f = existingSubscriptions === null || existingSubscriptions === void 0 ? void 0 : existingSubscriptions[0]) === null || _f === void 0 ? void 0 : _f.duration_days;
                    durationDays = Number.isFinite(Number(durationFromSubscription)) && durationFromSubscription > 0
                        ? durationFromSubscription
                        : 30;
                    now = new Date();
                    nextRenewal = new Date(now);
                    nextRenewal.setDate(nextRenewal.getDate() + durationDays);
                    resellerPrice = extractResellerPriceFromNotes(order.notes);
                    if (!(existingSubscriptions && existingSubscriptions.length > 0)) return [3 /*break*/, 9];
                    current = existingSubscriptions[0];
                    baseDate = current.next_renewal ? new Date(current.next_renewal) : now;
                    effectiveBase = Number.isNaN(baseDate.getTime()) ? now : baseDate;
                    extensionDays = current.duration_days || durationDays;
                    updatedRenewal = new Date(effectiveBase);
                    updatedRenewal.setDate(updatedRenewal.getDate() + extensionDays);
                    updateData = {
                        status: 'active',
                        last_renewal: now.toISOString(),
                        next_renewal: updatedRenewal.toISOString(),
                    };
                    if (resellerPrice !== null) {
                        updateData.custom_price = resellerPrice;
                    }
                    return [4 /*yield*/, client_1.supabase
                            .from('subscriptions')
                            .update(updateData)
                            .eq('id', current.id)];
                case 8:
                    updateError = (_g.sent()).error;
                    if (updateError)
                        throw updateError;
                    return [3 /*break*/, 11];
                case 9: return [4 /*yield*/, client_1.supabase
                        .from('subscriptions')
                        .insert([{
                            user_id: resolvedUserId,
                            service_name: cleanServiceName,
                            status: 'active',
                            duration_days: durationDays,
                            last_renewal: now.toISOString(),
                            next_renewal: nextRenewal.toISOString(),
                            custom_price: resellerPrice,
                        }])];
                case 10:
                    insertError = (_g.sent()).error;
                    if (insertError)
                        throw insertError;
                    _g.label = 11;
                case 11: return [4 /*yield*/, client_1.supabase
                        .from('orders')
                        .update({ status: 'completed' })
                        .eq('id', order.id)
                        .eq('status', 'pending')];
                case 12:
                    orderUpdateError = (_g.sent()).error;
                    if (orderUpdateError)
                        throw orderUpdateError;
                    synced++;
                    return [3 /*break*/, 14];
                case 13:
                    orderErr_1 = _g.sent();
                    failed++;
                    console.warn('[AdminSubscriptionsNew] Sync failed for order:', order.id, (orderErr_1 === null || orderErr_1 === void 0 ? void 0 : orderErr_1.message) || orderErr_1);
                    return [3 /*break*/, 14];
                case 14:
                    _i++;
                    return [3 /*break*/, 3];
                case 15:
                    sonner_1.toast.success("\u2705 Sincronizaci\u00F3n completada: ".concat(synced, " \u00F3rdenes procesadas").concat(failed > 0 ? ", ".concat(failed, " fallidas") : ''));
                    fetchAll();
                    return [3 /*break*/, 18];
                case 16:
                    err_2 = _g.sent();
                    console.error('[AdminSubscriptionsNew] Sync error:', err_2);
                    sonner_1.toast.error((err_2 === null || err_2 === void 0 ? void 0 : err_2.message) || 'Error sincronizando órdenes');
                    return [3 /*break*/, 18];
                case 17:
                    setSyncing(false);
                    return [7 /*endfinally*/];
                case 18: return [2 /*return*/];
            }
        });
    }); };
    /**
     * Cargar todas las suscripciones y perfil de usuarios
     */
    var getProfileLabel = function (profile, subscription) {
        var _a;
        return (profile === null || profile === void 0 ? void 0 : profile.display_name) || (profile === null || profile === void 0 ? void 0 : profile.email) || ((_a = subscription.user_id) === null || _a === void 0 ? void 0 : _a.slice(0, 8)) || 'Desconocido';
    };
    var getServicePrice = function (serviceName) {
        var _a;
        if (!serviceName)
            return 0;
        var match = services.find(function (service) { var _a; return ((_a = service.name) === null || _a === void 0 ? void 0 : _a.toLowerCase()) === serviceName.toLowerCase(); });
        return (_a = match === null || match === void 0 ? void 0 : match.price) !== null && _a !== void 0 ? _a : 0;
    };
    var activeSubscriptionCountByEmail = (0, react_1.useMemo)(function () {
        var counts = {};
        rows.forEach(function (row) {
            var _a;
            var email = (_a = row.credential_email) === null || _a === void 0 ? void 0 : _a.trim().toLowerCase();
            if (!email)
                return;
            if (row.status === 'active' || row.status === 'confirmed') {
                counts[email] = (counts[email] || 0) + 1;
            }
        });
        return counts;
    }, [rows]);
    var findProviderCostForSubscription = (0, react_1.useCallback)(function (subscription) {
        var _a;
        var email = ((_a = subscription.credential_email) === null || _a === void 0 ? void 0 : _a.trim().toLowerCase()) || '';
        if (subscription.service_id) {
            var profileCost = providerCosts.find(function (cost) { return cost.is_active && cost.tipo === 'profile' && cost.service_id === subscription.service_id; });
            if (profileCost)
                return profileCost;
        }
        if (email) {
            var accountCost = providerCosts.find(function (cost) {
                var _a;
                return cost.is_active &&
                    cost.tipo === 'account' &&
                    ((_a = cost.credential_email) === null || _a === void 0 ? void 0 : _a.trim().toLowerCase()) === email;
            });
            if (!accountCost) {
                var accountEntry_1 = providerAccounts.find(function (acc) { var _a; return ((_a = acc.credential_email) === null || _a === void 0 ? void 0 : _a.trim().toLowerCase()) === email; });
                if (accountEntry_1) {
                    accountCost = providerCosts.find(function (cost) {
                        var _a, _b;
                        return cost.is_active &&
                            cost.tipo === 'account' &&
                            ((_a = cost.service_name) === null || _a === void 0 ? void 0 : _a.toLowerCase()) === ((_b = accountEntry_1.service_name) === null || _b === void 0 ? void 0 : _b.toLowerCase());
                    });
                }
            }
            if (accountCost)
                return accountCost;
        }
        var exactCost = providerCosts.find(function (cost) { var _a, _b; return cost.is_active && ((_a = cost.service_name) === null || _a === void 0 ? void 0 : _a.toLowerCase()) === ((_b = subscription.service_name) === null || _b === void 0 ? void 0 : _b.toLowerCase()); });
        if (exactCost)
            return exactCost;
        return providerCosts.find(function (cost) { var _a, _b; return cost.is_active && ((_a = subscription.service_name) === null || _a === void 0 ? void 0 : _a.toLowerCase().includes(((_b = cost.service_name) === null || _b === void 0 ? void 0 : _b.toLowerCase()) || '')); }) || null;
    }, [providerAccounts, providerCosts]);
    var calculateSubscriptionProfit = (0, react_1.useCallback)(function (subscription) {
        var _a, _b, _c, _d, _e, _f;
        var price = getServicePrice(subscription.service_name);
        if (!subscription.service_name || price === 0)
            return null;
        var providerCost = findProviderCostForSubscription(subscription);
        if (!providerCost)
            return null;
        if (providerCost.tipo === 'profile') {
            var cost_1 = (_b = (_a = providerCost.cost_per_profile) !== null && _a !== void 0 ? _a : providerCost.cost_per_account) !== null && _b !== void 0 ? _b : 0;
            return price - cost_1;
        }
        if (providerCost.tipo === 'account') {
            var email = ((_c = subscription.credential_email) === null || _c === void 0 ? void 0 : _c.trim().toLowerCase()) || '';
            var activeCount = Math.max(1, activeSubscriptionCountByEmail[email] || 1);
            var realCost = ((_d = providerCost.cost_per_account) !== null && _d !== void 0 ? _d : 0) / activeCount;
            return price - realCost;
        }
        var cost = (_f = (_e = providerCost.cost_per_profile) !== null && _e !== void 0 ? _e : providerCost.cost_per_account) !== null && _f !== void 0 ? _f : 0;
        return price - cost;
    }, [findProviderCostForSubscription, getServicePrice, activeSubscriptionCountByEmail]);
    var rowsWithProfit = (0, react_1.useMemo)(function () {
        return rows.map(function (row) { return (__assign(__assign({}, row), { profit: calculateSubscriptionProfit(row) })); });
    }, [calculateSubscriptionProfit, rows]);
    var clearHighlightTimer = function (id) {
        var existing = highlightTimerRef.current[id];
        if (existing) {
            clearTimeout(existing);
            delete highlightTimerRef.current[id];
        }
    };
    var highlightRow = function (id) {
        if (!id)
            return;
        clearHighlightTimer(id);
        setHighlightedRows(function (prev) {
            var _a;
            return (__assign(__assign({}, prev), (_a = {}, _a[id] = true, _a)));
        });
        highlightTimerRef.current[id] = setTimeout(function () {
            setHighlightedRows(function (prev) {
                var next = __assign({}, prev);
                delete next[id];
                return next;
            });
            delete highlightTimerRef.current[id];
        }, 1800);
    };
    var fetchProfile = function (userId) { return __awaiter(_this, void 0, void 0, function () {
        var _a, data, error;
        return __generator(this, function (_b) {
            switch (_b.label) {
                case 0: return [4 /*yield*/, client_1.supabase
                        .from('profiles')
                        .select('user_id, display_name, email, phone, profile_phone')
                        .eq('user_id', userId)
                        .single()];
                case 1:
                    _a = _b.sent(), data = _a.data, error = _a.error;
                    if (error) {
                        console.warn('[AdminSubscriptionsNew] Error fetching profile for realtime update:', error);
                        return [2 /*return*/, null];
                    }
                    return [2 /*return*/, data];
            }
        });
    }); };
    var mapSubscriptionRow = function (subscription, profile) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j;
        var prof = profile || profileCacheRef.current.get(subscription.user_id) || null;
        return {
            id: subscription.id,
            user_id: subscription.user_id,
            service_name: subscription.service_name,
            status: subscription.status,
            next_renewal: subscription.next_renewal,
            last_renewal: subscription.last_renewal,
            credential_email: subscription.credential_email,
            credential_password: subscription.credential_password,
            profile_name: subscription.profile_name,
            profile_pin: subscription.profile_pin,
            subscription_code: (_a = subscription.subscription_code) !== null && _a !== void 0 ? _a : null,
            receipt_url: (_b = subscription.receipt_url) !== null && _b !== void 0 ? _b : null,
            phone: (_d = (_c = prof === null || prof === void 0 ? void 0 : prof.phone) !== null && _c !== void 0 ? _c : prof === null || prof === void 0 ? void 0 : prof.profile_phone) !== null && _d !== void 0 ? _d : undefined,
            profile_phone: (_f = (_e = prof === null || prof === void 0 ? void 0 : prof.profile_phone) !== null && _e !== void 0 ? _e : prof === null || prof === void 0 ? void 0 : prof.phone) !== null && _f !== void 0 ? _f : undefined,
            profile_display_name: (_g = prof === null || prof === void 0 ? void 0 : prof.display_name) !== null && _g !== void 0 ? _g : null,
            profile_email: (_h = prof === null || prof === void 0 ? void 0 : prof.email) !== null && _h !== void 0 ? _h : null,
            service_id: (_j = subscription.service_id) !== null && _j !== void 0 ? _j : null,
            client_label: getProfileLabel(prof, subscription),
            order_id: null,
        };
    };
    var fetchAll = function () { return __awaiter(_this, void 0, void 0, function () {
        var _a, subsRes, profilesRes, costsRes, accountsRes, message, profileMap_1, mapped, err_3, message;
        return __generator(this, function (_b) {
            switch (_b.label) {
                case 0:
                    _b.trys.push([0, 2, 3, 4]);
                    setFetchError(null);
                    setLoading(true);
                    return [4 /*yield*/, Promise.all([
                            client_1.supabase
                                .from('subscriptions')
                                .select('id, user_id, service_name, status, next_renewal, last_renewal, credential_email, credential_password, profile_name, profile_pin, receipt_url, service_id')
                                .order('created_at', { ascending: false }),
                            client_1.supabase.from('profiles').select('user_id, display_name, email, phone, profile_phone'),
                            client_1.supabase.from('provider_costs').select('id, service_name, cost_per_account, profiles_per_account, cost_per_profile, tipo, is_active, service_id'),
                            client_1.supabase.from('provider_accounts').select('service_name, credential_email'),
                        ])];
                case 1:
                    _a = _b.sent(), subsRes = _a[0], profilesRes = _a[1], costsRes = _a[2], accountsRes = _a[3];
                    if (subsRes.error) {
                        message = subsRes.error.message || 'Error cargando suscripciones';
                        setFetchError(message);
                        sonner_1.toast.error(message);
                        return [2 /*return*/];
                    }
                    profileMap_1 = new Map();
                    (profilesRes.data || []).forEach(function (p) { return profileMap_1.set(p.user_id, {
                        display_name: p.display_name,
                        email: p.email,
                        phone: p.phone,
                        profile_phone: p.profile_phone,
                    }); });
                    profileCacheRef.current = profileMap_1;
                    setProviderCosts(costsRes.data || []);
                    setProviderAccounts(accountsRes.data || []);
                    mapped = (subsRes.data || []).map(function (s) {
                        var _a;
                        var prof = (_a = profileMap_1.get(s.user_id)) !== null && _a !== void 0 ? _a : null;
                        return mapSubscriptionRow(s, prof);
                    });
                    if (isMountedRef.current) {
                        setRows(mapped);
                        fetchReceiptAvailability(mapped);
                    }
                    return [3 /*break*/, 4];
                case 2:
                    err_3 = _b.sent();
                    message = (err_3 === null || err_3 === void 0 ? void 0 : err_3.message) || 'Error cargando suscripciones';
                    console.error('[AdminSubscriptionsNew] fetch error', err_3);
                    setFetchError(message);
                    sonner_1.toast.error(message);
                    return [3 /*break*/, 4];
                case 3:
                    if (isMountedRef.current)
                        setLoading(false);
                    return [7 /*endfinally*/];
                case 4: return [2 /*return*/];
            }
        });
    }); };
    var fetchReceiptAvailability = function (rows) { return __awaiter(_this, void 0, void 0, function () {
        var subscriptionIds_1, userIds_1, subscriptionsQuery_1, _a, subscriptionsData, subsError, paymentData, phBySubId, phByUserId, existingUserIds_1, newReceipts, subscriptionMap_1, userMap_1, err_4;
        var _this = this;
        return __generator(this, function (_b) {
            switch (_b.label) {
                case 0:
                    _b.trys.push([0, 6, , 7]);
                    subscriptionIds_1 = Array.from(new Set(rows.map(function (row) { return row.id; }))).filter(Boolean);
                    userIds_1 = Array.from(new Set(rows.map(function (row) { return row.user_id; }))).filter(Boolean);
                    if (subscriptionIds_1.length === 0 && userIds_1.length === 0) {
                        setReceiptAvailableBySubscriptionId({});
                        setReceiptAvailableByUserId({});
                        return [2 /*return*/];
                    }
                    subscriptionsQuery_1 = client_1.supabase
                        .from('subscriptions')
                        .select('id, user_id, receipt_url')
                        .neq('receipt_url', null);
                    return [4 /*yield*/, (function () { return __awaiter(_this, void 0, void 0, function () {
                            return __generator(this, function (_a) {
                                if (subscriptionIds_1.length > 0 && userIds_1.length > 0) {
                                    return [2 /*return*/, subscriptionsQuery_1.or("id.in.(".concat(subscriptionIds_1.map(function (id) { return "'".concat(id.replace(/'/g, "''"), "'"); }).join(','), "),user_id.in.(").concat(userIds_1.map(function (id) { return "'".concat(id.replace(/'/g, "''"), "'"); }).join(','), ")"))];
                                }
                                if (subscriptionIds_1.length > 0) {
                                    return [2 /*return*/, subscriptionsQuery_1.in('id', subscriptionIds_1)];
                                }
                                return [2 /*return*/, subscriptionsQuery_1.in('user_id', userIds_1)];
                            });
                        }); })()];
                case 1:
                    _a = _b.sent(), subscriptionsData = _a.data, subsError = _a.error;
                    if (subsError) {
                        console.warn('[AdminSubscriptionsNew] subscriptions receipt_url load error:', subsError);
                    }
                    paymentData = [];
                    if (!(subscriptionIds_1.length > 0)) return [3 /*break*/, 3];
                    return [4 /*yield*/, client_1.supabase
                            .from('payment_history')
                            .select('subscription_id, user_id, receipt_url')
                            .in('subscription_id', subscriptionIds_1)
                            .neq('receipt_url', null)
                            .order('created_at', { ascending: false })];
                case 2:
                    phBySubId = (_b.sent()).data;
                    if (phBySubId && phBySubId.length > 0) {
                        paymentData = __spreadArray(__spreadArray([], paymentData, true), phBySubId, true);
                        console.debug('[AdminSubscriptionsNew] Found receipts by subscription_id:', phBySubId.length);
                    }
                    _b.label = 3;
                case 3:
                    if (!(userIds_1.length > 0)) return [3 /*break*/, 5];
                    return [4 /*yield*/, client_1.supabase
                            .from('payment_history')
                            .select('subscription_id, user_id, receipt_url')
                            .in('user_id', userIds_1)
                            .neq('receipt_url', null)
                            .order('created_at', { ascending: false })];
                case 4:
                    phByUserId = (_b.sent()).data;
                    if (phByUserId && phByUserId.length > 0) {
                        existingUserIds_1 = new Set(paymentData.map(function (p) { return p.user_id; }));
                        newReceipts = phByUserId.filter(function (r) { return !existingUserIds_1.has(r.user_id); });
                        paymentData = __spreadArray(__spreadArray([], paymentData, true), newReceipts, true);
                        console.debug('[AdminSubscriptionsNew] Found receipts by user_id:', newReceipts.length);
                    }
                    _b.label = 5;
                case 5:
                    if (paymentData.length === 0) {
                        console.debug('[AdminSubscriptionsNew] No receipt found in payment_history');
                    }
                    subscriptionMap_1 = {};
                    userMap_1 = {};
                    // Procesar subscriptions.receipt_url (PRIORIDAD)
                    (subscriptionsData || []).forEach(function (item) {
                        if (item.receipt_url) {
                            subscriptionMap_1[item.id] = true;
                            if (item.user_id)
                                userMap_1[item.user_id] = true;
                        }
                    });
                    // Procesar payment_history.receipt_url (FALLBACK)
                    (paymentData || []).forEach(function (item) {
                        if (item.receipt_url) {
                            if (item.subscription_id)
                                subscriptionMap_1[item.subscription_id] = true;
                            if (item.user_id)
                                userMap_1[item.user_id] = true;
                        }
                    });
                    if (isMountedRef.current) {
                        setReceiptAvailableBySubscriptionId(subscriptionMap_1);
                        setReceiptAvailableByUserId(userMap_1);
                    }
                    return [3 /*break*/, 7];
                case 6:
                    err_4 = _b.sent();
                    console.error('[AdminSubscriptionsNew] fetchReceiptAvailability error:', err_4);
                    return [3 /*break*/, 7];
                case 7: return [2 /*return*/];
            }
        });
    }); };
    var openReceiptModal = function (subscriptionId, userId, label) { return __awaiter(_this, void 0, void 0, function () {
        var receiptUrl, _a, subData, subError, phBySub, phByUser, normalizedReceiptUrl, err_5;
        var _b, _c;
        return __generator(this, function (_d) {
            switch (_d.label) {
                case 0:
                    setReceiptModalOpen(true);
                    setReceiptModalLoading(true);
                    setSelectedReceiptUrl(null);
                    setReceiptModalError(null);
                    setReceiptOwnerLabel(label || 'Comprobante de pago');
                    _d.label = 1;
                case 1:
                    _d.trys.push([1, 9, 10, 11]);
                    receiptUrl = null;
                    if (!subscriptionId) return [3 /*break*/, 3];
                    return [4 /*yield*/, client_1.supabase
                            .from('subscriptions')
                            .select('receipt_url')
                            .eq('id', subscriptionId)
                            .maybeSingle()];
                case 2:
                    _a = _d.sent(), subData = _a.data, subError = _a.error;
                    if (!subError && (subData === null || subData === void 0 ? void 0 : subData.receipt_url)) {
                        receiptUrl = subData.receipt_url;
                        console.debug('[AdminSubscriptionsNew] Receipt found in subscriptions:', subscriptionId);
                    }
                    _d.label = 3;
                case 3:
                    if (!!receiptUrl) return [3 /*break*/, 7];
                    if (!subscriptionId) return [3 /*break*/, 5];
                    return [4 /*yield*/, client_1.supabase
                            .from('payment_history')
                            .select('receipt_url')
                            .eq('subscription_id', subscriptionId)
                            .neq('receipt_url', null)
                            .order('created_at', { ascending: false })
                            .limit(1)];
                case 4:
                    phBySub = (_d.sent()).data;
                    if ((_b = phBySub === null || phBySub === void 0 ? void 0 : phBySub[0]) === null || _b === void 0 ? void 0 : _b.receipt_url) {
                        receiptUrl = phBySub[0].receipt_url;
                        console.debug('[AdminSubscriptionsNew] Receipt found in payment_history by subscription_id');
                    }
                    _d.label = 5;
                case 5:
                    if (!(!receiptUrl && userId)) return [3 /*break*/, 7];
                    return [4 /*yield*/, client_1.supabase
                            .from('payment_history')
                            .select('receipt_url')
                            .eq('user_id', userId)
                            .neq('receipt_url', null)
                            .order('created_at', { ascending: false })
                            .limit(1)];
                case 6:
                    phByUser = (_d.sent()).data;
                    if ((_c = phByUser === null || phByUser === void 0 ? void 0 : phByUser[0]) === null || _c === void 0 ? void 0 : _c.receipt_url) {
                        receiptUrl = phByUser[0].receipt_url;
                        console.debug('[AdminSubscriptionsNew] Receipt found in payment_history by user_id');
                    }
                    _d.label = 7;
                case 7:
                    if (!receiptUrl) {
                        setReceiptModalError('No se encontró comprobante para esta suscripción.');
                        return [2 /*return*/];
                    }
                    return [4 /*yield*/, (0, receiptPreviewUtils_1.resolveReceiptPublicUrl)(receiptUrl, userId)];
                case 8:
                    normalizedReceiptUrl = _d.sent();
                    if (!normalizedReceiptUrl) {
                        setReceiptModalError('No se pudo resolver la URL del comprobante.');
                    }
                    else {
                        setSelectedReceiptUrl(normalizedReceiptUrl);
                    }
                    return [3 /*break*/, 11];
                case 9:
                    err_5 = _d.sent();
                    console.error('[AdminSubscriptionsNew] openReceiptModal error:', err_5);
                    setReceiptModalError((err_5 === null || err_5 === void 0 ? void 0 : err_5.message) || 'Error cargando el comprobante');
                    return [3 /*break*/, 11];
                case 10:
                    setReceiptModalLoading(false);
                    return [7 /*endfinally*/];
                case 11: return [2 /*return*/];
            }
        });
    }); };
    var closeReceiptModal = function () {
        setReceiptModalOpen(false);
        setSelectedReceiptUrl(null);
        setReceiptModalError(null);
        setReceiptModalLoading(false);
        setReceiptOwnerLabel('');
    };
    (0, react_1.useEffect)(function () {
        isMountedRef.current = true;
        fetchServices();
        fetchAll();
        return function () { isMountedRef.current = false; };
    }, []);
    (0, react_1.useEffect)(function () {
        if (typeof window === 'undefined')
            return;
        window.sessionStorage.setItem(MANUAL_MODAL_KEY, String(showManualModal));
    }, [showManualModal]);
    // Realtime: refrescar la tabla cuando se inserte/actualice/borre cualquier suscripción.
    (0, react_1.useEffect)(function () {
        var channel = client_1.supabase.channel('admin-subscriptions-realtime');
        var handleSubscriptionChange = function (payload) { return __awaiter(_this, void 0, void 0, function () {
            var eventType, newRow, oldRow, profile, _a, row_1, profile, _b, row_2;
            return __generator(this, function (_c) {
                switch (_c.label) {
                    case 0:
                        console.debug('[AdminSubscriptionsNew] Realtime subscription change:', payload);
                        eventType = payload.eventType, newRow = payload.new, oldRow = payload.old;
                        if (!(eventType === 'INSERT' && newRow)) return [3 /*break*/, 4];
                        if (!newRow.user_id) return [3 /*break*/, 2];
                        return [4 /*yield*/, fetchProfile(newRow.user_id)];
                    case 1:
                        _a = _c.sent();
                        return [3 /*break*/, 3];
                    case 2:
                        _a = null;
                        _c.label = 3;
                    case 3:
                        profile = _a;
                        row_1 = mapSubscriptionRow(newRow, profile);
                        if (isMountedRef.current) {
                            setRows(function (prev) { return __spreadArray([row_1], prev, true); });
                            highlightRow(row_1.id);
                            sonner_1.toast.success('Nueva suscripción recibida');
                        }
                        return [2 /*return*/];
                    case 4:
                        if (!(eventType === 'UPDATE' && newRow)) return [3 /*break*/, 8];
                        if (!newRow.user_id) return [3 /*break*/, 6];
                        return [4 /*yield*/, fetchProfile(newRow.user_id)];
                    case 5:
                        _b = _c.sent();
                        return [3 /*break*/, 7];
                    case 6:
                        _b = null;
                        _c.label = 7;
                    case 7:
                        profile = _b;
                        row_2 = mapSubscriptionRow(newRow, profile);
                        if (isMountedRef.current) {
                            setRows(function (prev) {
                                var hasExisting = prev.some(function (item) { return item.id === row_2.id; });
                                if (hasExisting) {
                                    return prev.map(function (item) { return (item.id === row_2.id ? row_2 : item); });
                                }
                                return __spreadArray([row_2], prev, true);
                            });
                            highlightRow(row_2.id);
                            sonner_1.toast.success('Suscripción actualizada en tiempo real');
                        }
                        return [2 /*return*/];
                    case 8:
                        if (eventType === 'DELETE' && oldRow) {
                            if (isMountedRef.current) {
                                setRows(function (prev) { return prev.filter(function (item) { return item.id !== oldRow.id; }); });
                                sonner_1.toast.success('Suscripción eliminada');
                            }
                            return [2 /*return*/];
                        }
                        // Fallback: recargar si no sabemos exactamente qué pasó.
                        if (isMountedRef.current) {
                            fetchAll();
                        }
                        return [2 /*return*/];
                }
            });
        }); };
        var handleProfileChange = function (payload) { return __awaiter(_this, void 0, void 0, function () {
            var profile;
            return __generator(this, function (_a) {
                console.debug('[AdminSubscriptionsNew] Realtime profile change:', payload);
                profile = payload.new;
                if (!(profile === null || profile === void 0 ? void 0 : profile.user_id))
                    return [2 /*return*/];
                profileCacheRef.current.set(profile.user_id, {
                    display_name: profile.display_name,
                    email: profile.email,
                    phone: profile.phone,
                    profile_phone: profile.profile_phone,
                });
                if (!isMountedRef.current)
                    return [2 /*return*/];
                setRows(function (prev) {
                    var updatedIds = [];
                    var next = prev.map(function (item) {
                        var _a, _b, _c, _d;
                        if (item.user_id !== profile.user_id)
                            return item;
                        updatedIds.push(item.id);
                        return __assign(__assign({}, item), { phone: (_b = (_a = profile.phone) !== null && _a !== void 0 ? _a : profile.profile_phone) !== null && _b !== void 0 ? _b : item.phone, profile_phone: (_d = (_c = profile.profile_phone) !== null && _c !== void 0 ? _c : profile.phone) !== null && _d !== void 0 ? _d : item.profile_phone, client_label: getProfileLabel(profile, item) });
                    });
                    updatedIds.forEach(highlightRow);
                    return next;
                });
                sonner_1.toast.success('Datos de contacto actualizados');
                return [2 /*return*/];
            });
        }); };
        var handlePaymentHistoryChange = function (payload) {
            console.debug('[AdminSubscriptionsNew] Realtime payment_history change:', payload);
            if (isMountedRef.current) {
                fetchAll();
                sonner_1.toast.info('Actividad de pago registrada, tabla actualizada.');
            }
        };
        channel
            .on('postgres_changes', { event: '*', schema: 'public', table: 'subscriptions' }, handleSubscriptionChange)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, handleProfileChange)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'payment_history' }, handlePaymentHistoryChange)
            .subscribe();
        return function () {
            Object.values(highlightTimerRef.current).forEach(clearTimeout);
            client_1.supabase.removeChannel(channel);
        };
    }, []);
    var pendingCount = (0, react_1.useMemo)(function () { return rows.filter(function (r) { return r.status === 'pending_approval' || r.status === 'procesando_credenciales'; }).length; }, [rows]);
    var activeSubscriptionsCount = (0, react_1.useMemo)(function () { return rows.filter(function (r) { return r.status === 'active' || r.status === 'confirmed'; }).length; }, [rows]);
    var dueSoonCount = (0, react_1.useMemo)(function () {
        return rows.filter(function (r) {
            if (r.status !== 'active' && r.status !== 'confirmed')
                return false;
            if (!r.next_renewal)
                return false;
            var days = (0, trafficLightUtils_1.getDaysUntilExpiry)(r.next_renewal);
            return days !== null && days <= 7;
        }).length;
    }, [rows]);
    var expiredCount = (0, react_1.useMemo)(function () { return rows.filter(function (r) { return r.status === 'expired'; }).length; }, [rows]);
    var cancelledCount = (0, react_1.useMemo)(function () { return rows.filter(function (r) { return r.status === 'cancelled'; }).length; }, [rows]);
    var uniqueServicesCount = (0, react_1.useMemo)(function () { return new Set(rows.map(function (r) { return r.service_name; })).size; }, [rows]);
    var statusBadgeClasses = function (status) {
        if (status === 'pending_approval' || status === 'procesando_credenciales') {
            return 'bg-amber-500/15 border border-amber-500/30 text-amber-200';
        }
        if (status === 'expired') {
            return 'bg-destructive/15 border border-destructive/30 text-destructive';
        }
        return 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-200';
    };
    var formatDate = function (value) {
        if (!value)
            return 'N/A';
        return new Date(value).toLocaleDateString('es-VE', { timeZone: 'America/Caracas' });
    };
    var getInitials = function (label) {
        var words = label.trim().split(/\s+/).filter(Boolean);
        if (words.length === 0)
            return 'US';
        if (words.length === 1)
            return words[0].slice(0, 2).toUpperCase();
        return (words[0][0] + words[words.length - 1][0]).toUpperCase();
    };
    var isActiveSubscription = function (status) {
        return status === 'active' || status === 'confirmed';
    };
    var isAdmin = (0, useAuth_1.useAuth)().isAdmin;
    var filtered = (0, react_1.useMemo)(function () {
        var q = search.trim().toLowerCase();
        var list = rowsWithProfit;
        if (filter === 'pending') {
            list = list.filter(function (r) { return r.status === 'pending_approval' || r.status === 'procesando_credenciales'; });
            if (pendingRenewalScope === 'renewals') {
                list = list.filter(function (r) {
                    var serviceName = (r.service_name || '').toLowerCase();
                    return serviceName.includes('renovación') || serviceName.includes('renovacion');
                });
            }
        }
        if (filter === 'dueSoon') {
            list = list.filter(function (r) {
                if (r.status === 'expired' || r.status === 'cancelled')
                    return false;
                if (!r.next_renewal)
                    return false;
                var days = (0, trafficLightUtils_1.getDaysUntilExpiry)(r.next_renewal);
                return days !== null && days <= 7;
            });
        }
        if (filter === 'expired') {
            list = list.filter(function (r) { return r.status === 'expired'; });
        }
        if (filter === 'cancelled') {
            list = list.filter(function (r) { return r.status === 'cancelled'; });
        }
        if (q) {
            list = list.filter(function (r) {
                var email = r.profile_email || '';
                return (r.client_label.toLowerCase().includes(q) ||
                    email.toLowerCase().includes(q) ||
                    r.service_name.toLowerCase().includes(q));
            });
        }
        return list;
    }, [rows, search, filter]);
    var groupedUsers = (0, react_1.useMemo)(function () {
        var groups = new Map();
        filtered.forEach(function (row) {
            var _a;
            var existing = groups.get(row.user_id);
            var displayName = row.profile_display_name || row.client_label;
            var email = (_a = row.profile_email) !== null && _a !== void 0 ? _a : null;
            if (!existing) {
                groups.set(row.user_id, {
                    user_id: row.user_id,
                    display_name: displayName,
                    email: email,
                });
            }
        });
        return Array.from(groups.values()).map(function (group) {
            var subscriptions = filtered
                .filter(function (row) { return row.user_id === group.user_id; })
                .sort(function (a, b) { return (a.service_name || '').localeCompare(b.service_name || ''); });
            var activeSubscriptionCount = subscriptions.filter(function (sub) { return isActiveSubscription(sub.status); }).length;
            var anyExpiringSoon = subscriptions.some(function (sub) {
                if (!sub.next_renewal)
                    return false;
                var days = (0, trafficLightUtils_1.getDaysUntilExpiry)(sub.next_renewal);
                return days !== null && days <= 5;
            });
            return __assign(__assign({}, group), { subscriptions: subscriptions, activeSubscriptionCount: activeSubscriptionCount, anyExpiringSoon: anyExpiringSoon, initials: getInitials(group.display_name) });
        }).sort(function (a, b) { return a.display_name.localeCompare(b.display_name); });
    }, [filtered]);
    var toggleUserExpanded = function (userId) {
        setExpandedUsers(function (prev) {
            var _a;
            return (__assign(__assign({}, prev), (_a = {}, _a[userId] = !prev[userId], _a)));
        });
    };
    var expandAllUsers = function () {
        var expanded = {};
        groupedUsers.forEach(function (group) {
            expanded[group.user_id] = true;
        });
        setExpandedUsers(expanded);
    };
    var collapseAllUsers = function () {
        setExpandedUsers({});
    };
    var handleEditSubscription = function (sub) {
        setEditingSubscription(sub);
    };
    var handleDeleteSubscription = function (subId) { return __awaiter(_this, void 0, void 0, function () {
        var error, err_6;
        return __generator(this, function (_a) {
            switch (_a.label) {
                case 0:
                    if (!window.confirm('¿Eliminar esta suscripción? Esta acción no se puede deshacer.'))
                        return [2 /*return*/];
                    _a.label = 1;
                case 1:
                    _a.trys.push([1, 3, , 4]);
                    return [4 /*yield*/, client_1.supabase.from('subscriptions').delete().eq('id', subId)];
                case 2:
                    error = (_a.sent()).error;
                    if (error)
                        throw error;
                    setRows(function (prev) { return prev.filter(function (row) { return row.id !== subId; }); });
                    sonner_1.toast.success('✅ Suscripción eliminada');
                    return [3 /*break*/, 4];
                case 3:
                    err_6 = _a.sent();
                    console.error('[AdminSubscriptionsNew] delete subscription error:', err_6);
                    sonner_1.toast.error((err_6 === null || err_6 === void 0 ? void 0 : err_6.message) || 'Error eliminando suscripción');
                    return [3 /*break*/, 4];
                case 4: return [2 /*return*/];
            }
        });
    }); };
    var handleApprovePayment = function (subId) { return __awaiter(_this, void 0, void 0, function () {
        var result, errorMsg, err_7;
        var _a;
        return __generator(this, function (_b) {
            switch (_b.label) {
                case 0:
                    _b.trys.push([0, 2, , 3]);
                    return [4 /*yield*/, (0, orderService_1.approvePayment)(subId)];
                case 1:
                    result = _b.sent();
                    if (result === null || result === void 0 ? void 0 : result.error) {
                        errorMsg = typeof result.error === 'string' ? result.error : ((_a = result.error) === null || _a === void 0 ? void 0 : _a.message) || 'Error aprobando pago';
                        throw new Error(errorMsg);
                    }
                    sonner_1.toast.success('Pago aprobado correctamente');
                    fetchAll();
                    return [3 /*break*/, 3];
                case 2:
                    err_7 = _b.sent();
                    sonner_1.toast.error((err_7 === null || err_7 === void 0 ? void 0 : err_7.message) || 'Error aprobando pago');
                    return [3 /*break*/, 3];
                case 3: return [2 /*return*/];
            }
        });
    }); };
    var handleExportExcel = function () { return __awaiter(_this, void 0, void 0, function () {
        var error_1;
        return __generator(this, function (_a) {
            switch (_a.label) {
                case 0:
                    _a.trys.push([0, 2, 3, 4]);
                    setExportingExcel(true);
                    return [4 /*yield*/, (0, subscriptionExcelExport_1.exportSubscriptionsToExcel)(filtered.map(function (row) { return ({
                            id: row.id,
                            client_label: row.client_label || 'Cliente sin nombre',
                            user_id: row.user_id,
                            service_name: row.service_name,
                            credential_email: row.credential_email,
                            credential_password: row.credential_password,
                            profile_name: row.profile_name || row.client_label || null,
                            next_renewal: row.next_renewal || null,
                            created_at: row.last_renewal || null,
                            status: row.status,
                            price: 0,
                        }); }), "suscripciones-streaming-".concat(new Date().toISOString().slice(0, 10), ".xlsx"))];
                case 1:
                    _a.sent();
                    sonner_1.toast.success('Reporte exportado a Excel');
                    return [3 /*break*/, 4];
                case 2:
                    error_1 = _a.sent();
                    console.error('[AdminSubscriptionsNew] export error:', error_1);
                    sonner_1.toast.error('No se pudo exportar el reporte a Excel');
                    return [3 /*break*/, 4];
                case 3:
                    setExportingExcel(false);
                    return [7 /*endfinally*/];
                case 4: return [2 /*return*/];
            }
        });
    }); };
    if (loading) {
        return (<div className="flex justify-center py-16">
        <lucide_react_1.Loader2 className="w-6 h-6 animate-spin text-muted-foreground"/>
      </div>);
    }
    return (<div className="space-y-4 sm:space-y-5 md:space-y-6">
      <div className="grid gap-4 xl:grid-cols-[1.75fr_1fr]">
        <div>
          <p className="text-xs uppercase tracking-[0.3em] text-muted-foreground mb-2">Admin</p>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">Gestión de suscripciones</h1>
          {fetchError ? (<div className="mt-3 rounded-3xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
              <strong>Error:</strong> {fetchError}
            </div>) : null}
          <p className="text-xs sm:text-sm text-slate-400 mt-2">
            Sincronización automática de ventas + Creación manual + Semáforo de vencimiento
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button type='button' onClick={handleSyncOrders} disabled={syncing} className="w-full inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold disabled:opacity-50 transition" title="Sincronizar órdenes completadas con suscripciones">
            {syncing ? (<lucide_react_1.Loader2 className="w-3.5 sm:w-4 h-3.5 sm:h-4 animate-spin"/>) : (<lucide_react_1.Zap className="w-3.5 sm:w-4 h-3.5 sm:h-4"/>)}
            {syncing ? 'Sincronizando...' : 'Sincronizar Órdenes'}
          </button>
          <button type='button' onClick={handleExportExcel} disabled={exportingExcel || filtered.length === 0} className="w-full inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2.5 rounded-2xl bg-emerald-600/90 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold disabled:opacity-50 transition" title="Exportar el listado actual a Excel">
            {exportingExcel ? <lucide_react_1.Loader2 className="w-3.5 sm:w-4 h-3.5 sm:h-4 animate-spin"/> : <lucide_react_1.Download className="w-3.5 sm:w-4 h-3.5 sm:h-4"/>}
            {exportingExcel ? 'Exportando...' : 'Exportar Excel'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-3xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)] p-3 sm:p-4">
          <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.3em] text-muted-foreground mb-2 sm:mb-3">Suscripciones totales</p>
          <p className="text-xl sm:text-2xl font-bold text-white">{activeSubscriptionsCount}</p>
        </div>
        <div className="rounded-3xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)] p-3 sm:p-4">
          <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.3em] text-muted-foreground mb-2 sm:mb-3">Pendientes</p>
          <p className="text-xl sm:text-2xl font-bold text-white">{pendingCount}</p>
        </div>
        <div className="rounded-3xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)] p-3 sm:p-4">
          <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.3em] text-muted-foreground mb-2 sm:mb-3">Vencen en 7 días</p>
          <p className="text-xl sm:text-2xl font-bold text-white">{dueSoonCount}</p>
        </div>
        <div className="rounded-3xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)] p-3 sm:p-4">
          <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.3em] text-muted-foreground mb-2 sm:mb-3">Servicios distintos</p>
          <p className="text-xl sm:text-2xl font-bold text-white">{uniqueServicesCount}</p>
        </div>
      </div>

      <div className="relative w-full md:max-w-md">
        <lucide_react_1.Search className="absolute left-3 sm:left-4 top-1/2 h-3.5 sm:h-4 w-3.5 sm:w-4 -translate-y-1/2 text-muted-foreground"/>
        <input value={search} onChange={function (e) { return setSearch(e.target.value); }} placeholder="Buscar por cliente o servicio..." className="w-full rounded-3xl border border-border bg-secondary/70 py-2 sm:py-3 pl-10 sm:pl-12 pr-3 sm:pr-4 text-xs sm:text-sm text-white outline-none focus:border-primary transition"/>
      </div>

      <div className="flex justify-end mb-2">
        <button type="button" onClick={function () { return setShowManualModal(true); }} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs sm:text-sm font-semibold transition">
          <span>+ Nueva suscripción manual</span>
        </button>
      </div>

      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap gap-2 overflow-x-auto pb-2 md:pb-0">
          <button type="button" onClick={expandAllUsers} className="rounded-2xl bg-white/5 px-3 sm:px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/10 whitespace-nowrap flex-shrink-0">
            Expandir todo
          </button>
          <button type="button" onClick={collapseAllUsers} className="rounded-2xl bg-white/5 px-3 sm:px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/10 whitespace-nowrap flex-shrink-0">
            Contraer todo
          </button>
        </div>
        <div className="flex flex-col gap-3 sm:gap-2 sm:flex-row sm:items-center">
          {filter === 'pending' && (<div className="inline-flex rounded-3xl border border-white/10 bg-white/5 p-1">
              <button type="button" onClick={function () { return setPendingRenewalScope('all'); }} className={"px-3 py-2 rounded-2xl text-xs font-semibold transition ".concat(pendingRenewalScope === 'all'
                ? 'bg-[#1a6fff] text-white shadow-[0_0_20px_rgba(26,111,255,0.35)]'
                : 'text-slate-300 hover:bg-white/10')}>
                Todos los pendientes
              </button>
              <button type="button" onClick={function () { return setPendingRenewalScope('renewals'); }} className={"px-3 py-2 rounded-2xl text-xs font-semibold transition ".concat(pendingRenewalScope === 'renewals'
                ? 'bg-[#1a6fff] text-white shadow-[0_0_20px_rgba(26,111,255,0.35)]'
                : 'text-slate-300 hover:bg-white/10')}>
                Solo renovaciones
              </button>
            </div>)}
          <div className="flex flex-wrap gap-1.5 sm:gap-2 overflow-x-auto pb-2 md:pb-0">
            <button type="button" onClick={function () { return setFilter('all'); }} className={"px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all flex-shrink-0 whitespace-nowrap ".concat(filter === 'all'
            ? 'bg-primary text-primary-foreground shadow-[0_0_20px_hsl(var(--primary)/0.3)]'
            : 'bg-white/5 border border-white/10 text-slate-300 hover:bg-white/10')}>
              Todas ({rows.length})
            </button>
            <button type="button" onClick={function () { return setFilter('dueSoon'); }} className={"px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all flex-shrink-0 whitespace-nowrap ".concat(filter === 'dueSoon'
            ? 'bg-amber-500 text-slate-950 shadow-[0_0_20px_rgba(245,158,11,0.35)]'
            : 'bg-amber-500/10 border border-amber-500/30 text-amber-200 hover:bg-amber-500/20')}>
              Vence pronto ({dueSoonCount})
            </button>
            <button type="button" onClick={function () { return setFilter('pending'); }} className={"px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all flex items-center gap-1.5 sm:gap-2 flex-shrink-0 whitespace-nowrap ".concat(filter === 'pending'
            ? 'bg-emerald-600 text-white shadow-[0_0_20px_rgba(16,185,129,0.35)]'
            : 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20')}>
              Confirmaciones Pendientes ({pendingCount})
            </button>
            <button type="button" onClick={function () { return setFilter('expired'); }} className={"px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all flex-shrink-0 whitespace-nowrap ".concat(filter === 'expired'
            ? 'bg-gray-600 text-white shadow-[0_0_20px_rgba(75,85,99,0.35)]'
            : 'bg-gray-500/10 border border-gray-500/30 text-gray-300 hover:bg-gray-500/20')}>
              Expirados ({expiredCount})
            </button>
            <button type="button" onClick={function () { return setFilter('cancelled'); }} className={"px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all flex-shrink-0 whitespace-nowrap ".concat(filter === 'cancelled'
            ? 'bg-red-600 text-white shadow-[0_0_20px_rgba(220,38,38,0.35)]'
            : 'bg-red-500/10 border border-red-500/30 text-red-300 hover:bg-red-500/20')}>
              Cancelados ({cancelledCount})
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        {groupedUsers.map(function (group) { return (<UserSubscriptionGroupComponent_1.UserSubscriptionGroupComponent key={group.user_id} group={group} isOpen={Boolean(expandedUsers[group.user_id])} onToggleExpand={toggleUserExpanded} statusBadgeClasses={statusBadgeClasses} formatDate={formatDate} openReceiptModal={openReceiptModal} onEditSubscription={handleEditSubscription} onDeleteSubscription={handleDeleteSubscription} onApprovePayment={handleApprovePayment} isAdmin={isAdmin}/>); })}
        {groupedUsers.length === 0 && (<div className="text-center py-6 sm:py-8 text-xs sm:text-sm text-muted-foreground rounded-2xl border border-white/10 bg-black/40">
            No se encontraron suscripciones.
          </div>)}
      </div>

      {/* Modal de Nueva Suscripción Manual */}
      <ManualSubscriptionModal_1.ManualSubscriptionModal isOpen={showManualModal} onClose={function () { return setShowManualModal(false); }} onSuccess={function () {
            setShowManualModal(false);
            fetchAll();
        }} services={services}/>

      <EditSubscriptionModal_1.EditSubscriptionModal isOpen={editingSubscription !== null} subscription={editingSubscription} onClose={function () { return setEditingSubscription(null); }} onSuccess={function () {
            setEditingSubscription(null);
            fetchAll();
        }}/>

      {receiptModalOpen && (<div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={closeReceiptModal}/>
          <div className="relative w-full max-w-4xl overflow-hidden rounded-3xl border border-white/10 bg-[#030712] shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-white/10 px-5 py-4">
              <div>
                <p className="text-sm font-semibold text-white">Previsualizar comprobante</p>
                <p className="text-xs text-slate-400">{receiptOwnerLabel || 'Comprobante de pago'}</p>
              </div>
              <button type="button" onClick={closeReceiptModal} className="rounded-full p-2 text-slate-300 hover:bg-white/10 transition" aria-label="Cerrar previsualización">
                <lucide_react_1.X className="w-4 h-4"/>
              </button>
            </div>
            <div className="min-h-[260px] max-h-[calc(100vh-10rem)] overflow-auto p-5">
              {receiptModalLoading ? (<div className="flex min-h-[240px] items-center justify-center">
                  <lucide_react_1.Loader2 className="w-6 h-6 animate-spin text-primary"/>
                </div>) : receiptModalError ? (<div className="rounded-3xl border border-destructive/20 bg-destructive/10 p-6 text-center text-sm text-destructive">
                  {receiptModalError}
                </div>) : selectedReceiptUrl ? (<div className="space-y-4">
                  <ReceiptImageViewer_1.default receiptUrl={selectedReceiptUrl} altText="Comprobante de pago" className="w-full h-auto max-h-[70vh] object-contain"/>
                  <div className="flex justify-end">
                    <button type="button" onClick={closeReceiptModal} className="rounded-2xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition">
                      Cerrar
                    </button>
                  </div>
                </div>) : (<div className="rounded-3xl border border-white/10 bg-white/5 p-6 text-center text-sm text-slate-300">
                  No se encontró ningún comprobante para esta suscripción.
                </div>)}
            </div>
          </div>
        </div>)}
    </div>);
}
