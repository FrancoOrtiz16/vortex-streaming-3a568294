"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveReceiptPublicUrl = void 0;
var client_1 = require("@/integrations/supabase/client");
var RECEIPTS_BUCKET = 'receipts';
var PUBLIC_RECEIPT_URL_PATTERN = /\/storage\/v1\/object\/public\/receipts\/(.+)$/;
var extractReceiptPathFromPublicUrl = function (receiptUrl) {
    var _a;
    try {
        var url = new URL(receiptUrl);
        var match = url.pathname.match(PUBLIC_RECEIPT_URL_PATTERN);
        return (_a = match === null || match === void 0 ? void 0 : match[1]) !== null && _a !== void 0 ? _a : null;
    }
    catch (_b) {
        return null;
    }
};
var buildReceiptPathCandidates = function (receiptUrl, userId) {
    var normalized = receiptUrl.trim();
    var paths = new Set();
    var addCandidate = function (path) {
        if (!path)
            return;
        var trimmed = path.trim();
        if (!trimmed)
            return;
        paths.add(trimmed.replace(/^[\/]+/, ''));
    };
    addCandidate(normalized);
    addCandidate(normalized.replace(/^receipts[\/]+/, ''));
    if (userId) {
        addCandidate("".concat(userId, "/").concat(normalized));
        addCandidate("".concat(userId, "/").concat(normalized.replace(/^receipts[\/]+/, '')));
    }
    var publicPath = extractReceiptPathFromPublicUrl(normalized);
    if (publicPath)
        addCandidate(publicPath);
    return Array.from(paths);
};
var getSignedReceiptUrl = function (path) { return __awaiter(void 0, void 0, void 0, function () {
    var _a, data, error;
    return __generator(this, function (_b) {
        switch (_b.label) {
            case 0: return [4 /*yield*/, client_1.supabase.storage.from(RECEIPTS_BUCKET).createSignedUrl(path, 60)];
            case 1:
                _a = _b.sent(), data = _a.data, error = _a.error;
                if (error || !(data === null || data === void 0 ? void 0 : data.signedUrl)) {
                    return [2 /*return*/, null];
                }
                return [2 /*return*/, data.signedUrl];
        }
    });
}); };
var resolveReceiptPublicUrl = function (receiptUrl, userId) { return __awaiter(void 0, void 0, void 0, function () {
    var normalized, storagePath, signedUrl, candidates, _i, candidates_1, candidate, signedUrl;
    return __generator(this, function (_a) {
        switch (_a.label) {
            case 0:
                if (!receiptUrl)
                    return [2 /*return*/, null];
                normalized = receiptUrl.trim();
                if (!(normalized.startsWith('http://') || normalized.startsWith('https://'))) return [3 /*break*/, 3];
                storagePath = extractReceiptPathFromPublicUrl(normalized);
                if (!storagePath) return [3 /*break*/, 2];
                return [4 /*yield*/, getSignedReceiptUrl(storagePath)];
            case 1:
                signedUrl = _a.sent();
                if (signedUrl)
                    return [2 /*return*/, signedUrl];
                _a.label = 2;
            case 2: return [2 /*return*/, normalized];
            case 3:
                candidates = buildReceiptPathCandidates(normalized, userId);
                _i = 0, candidates_1 = candidates;
                _a.label = 4;
            case 4:
                if (!(_i < candidates_1.length)) return [3 /*break*/, 7];
                candidate = candidates_1[_i];
                return [4 /*yield*/, getSignedReceiptUrl(candidate)];
            case 5:
                signedUrl = _a.sent();
                if (signedUrl)
                    return [2 /*return*/, signedUrl];
                _a.label = 6;
            case 6:
                _i++;
                return [3 /*break*/, 4];
            case 7: return [2 /*return*/, null];
        }
    });
}); };
exports.resolveReceiptPublicUrl = resolveReceiptPublicUrl;
