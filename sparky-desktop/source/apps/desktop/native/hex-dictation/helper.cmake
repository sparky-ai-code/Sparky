# Included at the end of the pinned upstream's root CMakeLists, which
# expects transcribe.cpp to be built as the top-level project.
add_executable(sparky-hex-dictate "${CMAKE_CURRENT_LIST_DIR}/main.c")
target_link_libraries(sparky-hex-dictate PRIVATE transcribe)
install(TARGETS sparky-hex-dictate RUNTIME DESTINATION . COMPONENT sparky-hex-dictate)
