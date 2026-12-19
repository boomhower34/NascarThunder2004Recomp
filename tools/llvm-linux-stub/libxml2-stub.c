/* stand-in for libxml2 so lld starts without it: lld only uses libxml2 to merge Windows manifests, never done here */
void __attribute__((noreturn)) nt04_xml_missing(void) { __builtin_trap(); }
#define S(n) void n(void) { nt04_xml_missing(); }
S(xmlAddChild) S(xmlCopyNamespace) S(xmlDocDumpFormatMemoryEnc) S(xmlDocGetRootElement) S(xmlDocSetRootElement) S(xmlFreeDoc) S(xmlFreeNode) S(xmlFreeNs) S(xmlNewDoc) S(xmlNewNs) S(xmlNewProp) S(xmlSetGenericErrorFunc) S(xmlStrdup) S(xmlUnlinkNode) S(xmlReadMemory)
void (*xmlFree)(void *) = 0;
